import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { authenticateToken, requireAdmin } from '../../middlewares/auth.middleware.js';
import { logAudit } from '../../middlewares/audit.service.js';
import { getParam } from '../../shared/params.js';
import { nullableText, firstZodError } from '../../shared/zod.js';

export const paymentsRouter = Router();

paymentsRouter.use(authenticateToken);

const settlePaymentSchema = z.object({
  amountToPay: z.coerce.number().positive('Valor do pagamento deve ser positivo'),
  paymentMethod: z.enum(['PIX', 'TED', 'DINHEIRO', 'BOLETO'], {
    errorMap: () => ({ message: 'Forma de pagamento inválida' }),
  }),
  receiptUrl: nullableText(),
  notes: nullableText(),
  // Peças (por item da OS) às quais este pagamento se refere
  items: z
    .array(
      z.object({
        serviceOrderItemId: z.string().uuid('Item inválido'),
        quantity: z.coerce.number().int('Quantidade deve ser inteira').min(0, 'Quantidade inválida'),
      })
    )
    .optional(),
});

// Listar Pagamentos
paymentsRouter.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = req.user!;
    const { status, thirdPartyId } = req.query as { status?: string; thirdPartyId?: string };

    const where: any = { companyId: user.companyId };

    if (user.role === 'COSTUREIRA') {
      if (!user.thirdPartyId) {
        res.json([]);
        return;
      }
      where.thirdPartyId = user.thirdPartyId;
    } else if (thirdPartyId && thirdPartyId !== 'TODAS') {
      where.thirdPartyId = thirdPartyId;
    }

    // Cancelados só aparecem quando filtrados explicitamente
    where.status = status && status !== 'TODOS' ? status : { not: 'CANCELADO' };

    const payments = await prisma.payment.findMany({
      where,
      include: {
        thirdParty: { select: { id: true, name: true, pixKey: true, pixType: true, phone: true } },
        serviceOrder: { select: { id: true, orderNumber: true, totalPieces: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json(payments);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao listar pagamentos' });
  }
});

// Detalhes do pagamento com OS completa para validação
paymentsRouter.get('/:paymentId', async (req: Request, res: Response): Promise<void> => {
  try {
    const paymentId = getParam(req, 'paymentId');
    const user = req.user!;

    const payment = await prisma.payment.findFirst({
      where: { id: paymentId, companyId: user.companyId },
      include: {
        thirdParty: { select: { id: true, name: true, pixKey: true, pixType: true, phone: true, whatsapp: true } },
        records: { orderBy: { paidAt: 'desc' } },
        serviceOrder: {
          include: {
            items: { orderBy: { createdAt: 'asc' } },
            deliveries: { include: { items: { include: { serviceOrderItem: true } } }, orderBy: { createdAt: 'desc' } },
            thirdParty: { select: { id: true, name: true } },
          },
        },
      },
    });

    if (!payment) {
      res.status(404).json({ error: 'Pagamento não encontrado' });
      return;
    }

    if (user.role === 'COSTUREIRA' && user.thirdPartyId !== payment.thirdPartyId) {
      res.status(403).json({ error: 'Acesso negado' });
      return;
    }

    res.json(payment);
  } catch (err) {
    res.status(500).json({ error: 'Erro ao carregar detalhes do pagamento' });
  }
});

// Registrar baixa de pagamento (Admin)
paymentsRouter.post('/:paymentId/pay', requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const paymentId = getParam(req, 'paymentId');
    const parseResult = settlePaymentSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: firstZodError(parseResult.error) });
      return;
    }

    const { amountToPay, paymentMethod, receiptUrl, notes } = parseResult.data;
    const paidItems = (parseResult.data.items || []).filter((i) => i.quantity > 0);

    const payment = await prisma.payment.findFirst({
      where: { id: paymentId, companyId: req.user!.companyId },
      include: { serviceOrder: { include: { items: true } }, thirdParty: true },
    });

    if (!payment) {
      res.status(404).json({ error: 'Registro de pagamento não encontrado' });
      return;
    }

    if (payment.status === 'PAGO' || payment.status === 'CANCELADO') {
      res.status(400).json({ error: payment.status === 'PAGO' ? 'Este pagamento já está quitado' : 'Este pagamento foi cancelado' });
      return;
    }

    const round2 = (v: number) => Math.round(v * 100) / 100;
    if (round2(amountToPay) > round2(payment.remainingAmount)) {
      res.status(400).json({
        error: `Valor maior que o restante a pagar (${payment.remainingAmount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })})`,
      });
      return;
    }

    const osItems = payment.serviceOrder.items;

    // Valida as peças informadas
    const itemTotals = new Map<string, number>();
    for (const it of paidItems) {
      itemTotals.set(it.serviceOrderItemId, (itemTotals.get(it.serviceOrderItemId) || 0) + it.quantity);
    }
    for (const [itemId, qty] of itemTotals) {
      const osItem = osItems.find((i) => i.id === itemId);
      if (!osItem) {
        res.status(400).json({ error: 'Item informado não pertence a esta OS' });
        return;
      }
      const available = osItem.quantityRequested - osItem.quantityPaid;
      if (qty > available) {
        res.status(400).json({
          error: `"${osItem.productName}": só restam ${available} peça${available === 1 ? '' : 's'} a pagar`,
        });
        return;
      }
    }

    const newPaidAmount = round2(payment.paidAmount + amountToPay);
    const newRemaining = Math.max(0, round2(payment.calculatedAmount - newPaidAmount));
    const newStatus = newRemaining <= 0 ? 'PAGO' : 'PARCIAL';

    // Quitação sem detalhamento: considera pagas todas as peças devidas
    if (newStatus === 'PAGO' && itemTotals.size === 0) {
      for (const osItem of osItems) {
        const due = osItem.quantityApproved > 0 ? osItem.quantityApproved : osItem.quantityRequested;
        const extra = Math.max(0, due - osItem.quantityPaid);
        if (extra > 0) itemTotals.set(osItem.id, extra);
      }
    }

    const recordItems = [...itemTotals.entries()].map(([itemId, quantity]) => {
      const osItem = osItems.find((i) => i.id === itemId)!;
      return { serviceOrderItemId: itemId, productName: osItem.productName, quantity, unitPrice: osItem.unitPrice };
    });
    const piecesPaid = recordItems.reduce((sum, i) => sum + i.quantity, 0);

    const updated = await prisma.$transaction(async (tx) => {
      for (const it of recordItems) {
        await tx.serviceOrderItem.update({
          where: { id: it.serviceOrderItemId },
          data: { quantityPaid: { increment: it.quantity } },
        });
      }

      await tx.paymentRecord.create({
        data: {
          paymentId,
          amount: round2(amountToPay),
          paymentMethod,
          notes,
          piecesPaid,
          itemsJson: recordItems.length ? JSON.stringify(recordItems) : null,
          createdBy: req.user!.name,
        },
      });

      return tx.payment.update({
        where: { id: paymentId },
        data: {
          paidAmount: newPaidAmount,
          remainingAmount: newRemaining,
          status: newStatus,
          paymentMethod,
          paidAt: new Date(),
          receiptUrl: receiptUrl ?? payment.receiptUrl,
          notes: notes ? `${payment.notes ? payment.notes + ' | ' : ''}${notes}` : payment.notes,
        },
      });
    });

    await logAudit({
      req,
      action: 'PAYMENT',
      entity: 'Payment',
      entityId: paymentId,
      newValues: { paid: amountToPay, totalPaid: newPaidAmount, status: newStatus, method: paymentMethod, piecesPaid },
    });

    res.json(updated);
  } catch (err) {
    console.error('Erro ao baixar pagamento:', err);
    res.status(500).json({ error: 'Erro ao registrar baixa de pagamento' });
  }
});
