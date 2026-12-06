import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { authenticateToken } from '../../middlewares/auth.middleware.js';
import { logAudit } from '../../middlewares/audit.service.js';
import { canTransitionOS, OS_STATUS } from '../../shared/stateMachine.js';
import { computeSituationLabel } from '../../shared/situation.js';
import { ensurePaymentForOrder, syncPaymentFromApprovedItems } from '../../shared/payment.service.js';
import { getParam } from '../../shared/params.js';
import { nullableText, emptyToNull, firstZodError } from '../../shared/zod.js';
import { buildOrderPdf } from './order-pdf.js';

export const serviceOrdersRouter = Router();

serviceOrdersRouter.use(authenticateToken);

const createOrderItemSchema = z.object({
  productId: z.preprocess(emptyToNull, z.string().uuid().nullable().optional()),
  productName: z.string().trim().min(1, 'Nome do produto é obrigatório'),
  description: nullableText(),
  quantityRequested: z.coerce.number().int('Quantidade deve ser inteira').positive('Quantidade deve ser positiva'),
  unitPrice: z.coerce.number().min(0, 'Valor unitário inválido'),
});

const dueDateSchema = z
  .string()
  .refine((v) => !Number.isNaN(new Date(v).getTime()), 'Prazo de entrega inválido');

const createServiceOrderSchema = z.object({
  thirdPartyId: z.string().uuid('Selecione a costureira'),
  pricingModel: z.enum(['UNIT_PRICE', 'FIXED_PRICE']),
  fixedPriceAmount: z.coerce.number().min(0, 'Valor fechado inválido').optional().nullable(),
  dueDate: dueDateSchema,
  notes: nullableText(),
  requiresAcceptance: z.boolean().optional(),
  orderNumber: z.preprocess(
    (v) => (v === '' || v === null ? undefined : v),
    z.coerce.number().int('Número da OS inválido').positive('Número da OS inválido').max(99999999).optional()
  ),
  items: z.array(createOrderItemSchema).min(1, 'A OS deve conter ao menos um item'),
}).superRefine((data, ctx) => {
  if (data.pricingModel === 'FIXED_PRICE' && (data.fixedPriceAmount == null || data.fixedPriceAmount <= 0)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Informe o valor fechado da OS', path: ['fixedPriceAmount'] });
  }
});

const updateServiceOrderSchema = z.object({
  pricingModel: z.enum(['UNIT_PRICE', 'FIXED_PRICE']).optional(),
  fixedPriceAmount: z.coerce.number().min(0).optional().nullable(),
  dueDate: dueDateSchema.optional(),
  notes: nullableText(),
  items: z.array(createOrderItemSchema).min(1, 'A OS deve conter ao menos um item').optional(),
});

const statusChangeSchema = z.object({
  nextStatus: z.enum(Object.values(OS_STATUS) as [string, ...string[]], {
    errorMap: () => ({ message: 'Status de destino inválido' }),
  }),
  reason: nullableText(),
});

// Listagem de Ordens de Serviço com filtros abrangentes
serviceOrdersRouter.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = req.user!;
    const companyId = user.companyId;

    const { status, thirdPartyId, startDate, endDate, search, paymentStatus, situation } = req.query as {
      status?: string;
      thirdPartyId?: string;
      startDate?: string;
      endDate?: string;
      search?: string;
      paymentStatus?: string;
      situation?: string;
    };

    const where: any = { companyId };

    // Se o usuário for COSTUREIRA, só vê as suas próprias OS
    if (user.role === 'COSTUREIRA') {
      if (!user.thirdPartyId) {
        res.json([]);
        return;
      }
      where.thirdPartyId = user.thirdPartyId;
    } else if (thirdPartyId && thirdPartyId !== 'TODAS') {
      where.thirdPartyId = thirdPartyId;
    }

    if (status && status !== 'TODOS') {
      if (status === 'ATRASADA') {
        where.dueDate = { lt: new Date() };
        where.status = { notIn: ['FINALIZADA', 'CANCELADA'] };
      } else {
        where.status = status;
      }
    }

    if (paymentStatus && paymentStatus !== 'TODOS') {
      where.payments = { some: { status: paymentStatus } };
    }

    if (situation === 'ENTREGUE_E_PAGO') {
      where.status = 'FINALIZADA';
      where.payments = { some: { status: 'PAGO' } };
    } else if (situation === 'ENTREGUE_PENDENTE') {
      where.status = 'FINALIZADA';
      where.payments = { some: { status: { in: ['PENDENTE', 'PARCIAL'] } } };
    } else if (situation === 'ENTREGUE_PARCIAL_PAGO_PARCIAL') {
      where.status = { in: ['PARCIALMENTE_ENTREGUE', 'CONFERENCIA'] };
      where.payments = { some: { status: 'PARCIAL' } };
    } else if (situation === 'ENTREGUE_PARCIAL_PENDENTE') {
      where.status = { in: ['PARCIALMENTE_ENTREGUE', 'CONFERENCIA'] };
      where.payments = { some: { status: 'PENDENTE' } };
    }

    if (startDate && !Number.isNaN(new Date(startDate).getTime())) {
      where.createdAt = { ...where.createdAt, gte: new Date(startDate) };
    }
    if (endDate && !Number.isNaN(new Date(endDate).getTime())) {
      where.createdAt = { ...where.createdAt, lte: new Date(endDate) };
    }

    if (search?.trim()) {
      const term = search.trim();
      const parsedNum = parseInt(term.replace('#', ''), 10);
      where.OR = [
        ...(isNaN(parsedNum) ? [] : [{ orderNumber: parsedNum }]),
        { thirdParty: { name: { contains: term, mode: 'insensitive' } } },
        { notes: { contains: term, mode: 'insensitive' } },
        { items: { some: { productName: { contains: term, mode: 'insensitive' } } } },
      ];
    }

    const orders = await prisma.serviceOrder.findMany({
      where,
      include: {
        thirdParty: {
          select: { id: true, name: true, phone: true, whatsapp: true, city: true },
        },
        items: true,
        payments: true,
        acceptanceTokens: {
          where: { revoked: false },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
      orderBy: { orderNumber: 'desc' },
    });

    const now = new Date();

    const formatted = orders.map((os) => {
      let totalProduced = 0;
      let totalDelivered = 0;
      let totalApproved = 0;
      let totalRejected = 0;

      os.items.forEach((it) => {
        totalProduced += it.quantityProduced;
        totalDelivered += it.quantityDelivered;
        totalApproved += it.quantityApproved;
        totalRejected += it.quantityRejected;
      });

      const isDelayed = !['FINALIZADA', 'CANCELADA'].includes(os.status) && new Date(os.dueDate) < now;

      const progressProduction = os.totalPieces > 0 ? Math.min(100, Math.round((totalProduced / os.totalPieces) * 100)) : 0;
      const progressDelivery = os.totalPieces > 0 ? Math.min(100, Math.round((totalDelivered / os.totalPieces) * 100)) : 0;

      const payment = os.payments.find((p) => p.status !== 'CANCELADO') || os.payments[0] || null;
      const situationLabel = computeSituationLabel(
        os.status,
        os.totalPieces,
        totalApproved,
        totalDelivered,
        payment?.status
      );

      return {
        id: os.id,
        orderNumber: os.orderNumber,
        formattedNumber: `#${String(os.orderNumber).padStart(6, '0')}`,
        status: os.status,
        isDelayed,
        pricingModel: os.pricingModel,
        fixedPriceAmount: os.fixedPriceAmount,
        totalPieces: os.totalPieces,
        totalAmount: os.totalAmount,
        dueDate: os.dueDate,
        sentAt: os.sentAt,
        version: os.version,
        notes: os.notes,
        requiresAcceptance: os.requiresAcceptance,
        createdAt: os.createdAt,
        thirdParty: os.thirdParty,
        activeToken: os.acceptanceTokens[0]?.token || null,
        situationLabel,
        payment: payment
          ? {
              id: payment.id,
              status: payment.status,
              expectedAmount: payment.expectedAmount,
              calculatedAmount: payment.calculatedAmount,
              paidAmount: payment.paidAmount,
              remainingAmount: payment.remainingAmount,
              paymentMethod: payment.paymentMethod,
              paidAt: payment.paidAt,
            }
          : null,
        metrics: {
          totalProduced,
          totalDelivered,
          totalApproved,
          totalRejected,
          progressProduction,
          progressDelivery,
        },
      };
    });

    res.json(formatted);
  } catch (err) {
    console.error('Erro ao listar OS:', err);
    res.status(500).json({ error: 'Erro ao listar ordens de serviço' });
  }
});

async function getNextOrderNumber(companyId: string) {
  const lastOrder = await prisma.serviceOrder.findFirst({
    where: { companyId },
    orderBy: { orderNumber: 'desc' },
    select: { orderNumber: true },
  });
  return (lastOrder?.orderNumber ?? 0) + 1;
}

// Próximo número sequencial de OS (sugestão para o formulário)
serviceOrdersRouter.get('/next-number', async (req: Request, res: Response): Promise<void> => {
  try {
    if (req.user!.role !== 'ADMIN') {
      res.status(403).json({ error: 'Acesso restrito ao perfil de Administrador' });
      return;
    }
    res.json({ orderNumber: await getNextOrderNumber(req.user!.companyId) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao gerar número da OS' });
  }
});

// Detalhes completos da OS
serviceOrdersRouter.get('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = req.user!;
    const id = getParam(req, 'id');

    if (user.role === 'COSTUREIRA' && !user.thirdPartyId) {
      res.status(404).json({ error: 'Ordem de serviço não encontrada' });
      return;
    }

    const os = await prisma.serviceOrder.findFirst({
      where: {
        id,
        companyId: user.companyId,
        ...(user.role === 'COSTUREIRA' ? { thirdPartyId: user.thirdPartyId! } : {}),
      },
      include: {
        thirdParty: true,
        createdByUser: { select: { id: true, name: true, email: true } },
        items: {
          include: {
            productionRecords: { orderBy: { createdAt: 'desc' } },
            product: {
              select: {
                id: true,
                sku: true,
                attachments: { select: { id: true, kind: true, fileName: true, mimeType: true, size: true } },
              },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
        deliveries: {
          include: {
            items: { include: { serviceOrderItem: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
        payments: { include: { records: { orderBy: { paidAt: 'desc' } } } },
        acceptanceRecords: { orderBy: { timestamp: 'desc' } },
        acceptanceTokens: {
          where: { revoked: false },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
        statusHistory: { orderBy: { createdAt: 'desc' } },
      },
    });

    if (!os) {
      res.status(404).json({ error: 'Ordem de serviço não encontrada' });
      return;
    }

    const isDelayed = !['FINALIZADA', 'CANCELADA'].includes(os.status) && new Date(os.dueDate) < new Date();

    res.json({
      ...os,
      isDelayed,
      formattedNumber: `#${String(os.orderNumber).padStart(6, '0')}`,
      activeToken: os.acceptanceTokens[0]?.token || null,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao buscar dados da OS' });
  }
});

// Criação de nova Ordem de Serviço
serviceOrdersRouter.post('/', async (req: Request, res: Response): Promise<void> => {
  try {
    if (req.user!.role !== 'ADMIN') {
      res.status(403).json({ error: 'Apenas administradores podem criar Ordens de Serviço' });
      return;
    }

    const parseResult = createServiceOrderSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: firstZodError(parseResult.error) });
      return;
    }

    const { thirdPartyId, pricingModel, fixedPriceAmount, dueDate, notes, items } = parseResult.data;
    const requiresAcceptance = parseResult.data.requiresAcceptance ?? false;
    const companyId = req.user!.companyId;

    const thirdParty = await prisma.thirdParty.findFirst({ where: { id: thirdPartyId, companyId } });
    if (!thirdParty) {
      res.status(400).json({ error: 'Costureira não encontrada' });
      return;
    }
    if (thirdParty.status !== 'ATIVO') {
      res.status(400).json({ error: 'Esta costureira está inativa' });
      return;
    }

    // Número da OS: informado pelo usuário ou próximo da sequência da empresa
    let nextOrderNumber = parseResult.data.orderNumber ?? (await getNextOrderNumber(companyId));
    if (parseResult.data.orderNumber) {
      const taken = await prisma.serviceOrder.findFirst({ where: { companyId, orderNumber: nextOrderNumber }, select: { id: true } });
      if (taken) {
        res.status(400).json({ error: `Já existe uma OS com o número ${String(nextOrderNumber).padStart(6, '0')}` });
        return;
      }
    }

    let totalPieces = 0;
    let computedAmount = 0;

    const formattedItems = items.map((it) => {
      const itemTotal = it.quantityRequested * it.unitPrice;
      totalPieces += it.quantityRequested;
      computedAmount += itemTotal;
      return {
        productId: it.productId || null,
        productName: it.productName,
        description: it.description || null,
        quantityRequested: it.quantityRequested,
        unitPrice: it.unitPrice,
        totalPrice: itemTotal,
      };
    });

    const finalAmount = pricingModel === 'FIXED_PRICE' && fixedPriceAmount != null ? fixedPriceAmount : computedAmount;

    const newOrder = await prisma.serviceOrder.create({
      data: {
        companyId,
        orderNumber: nextOrderNumber,
        thirdPartyId,
        createdByUserId: req.user!.id,
        pricingModel,
        fixedPriceAmount: pricingModel === 'FIXED_PRICE' ? fixedPriceAmount : null,
        totalPieces,
        totalAmount: finalAmount,
        dueDate: new Date(dueDate),
        status: requiresAcceptance ? OS_STATUS.RASCUNHO : OS_STATUS.ACEITA,
        requiresAcceptance,
        ...(requiresAcceptance ? {} : { acceptedAt: new Date(), acceptanceType: 'DISPENSADO' }),
        notes,
        items: {
          create: formattedItems,
        },
      },
      include: {
        items: true,
        thirdParty: true,
      },
    });

    // Registra histórico inicial de status
    await prisma.orderStatusHistory.create({
      data: {
        serviceOrderId: newOrder.id,
        fromStatus: 'NOVA',
        toStatus: newOrder.status,
        changedBy: req.user!.name,
        reason: requiresAcceptance
          ? 'Criação inicial da Ordem de Serviço (aguarda envio para aceite)'
          : 'Ordem de Serviço criada e liberada para produção (sem necessidade de aceite)',
      },
    });

    await ensurePaymentForOrder(newOrder.id);

    await logAudit({
      req,
      action: 'CREATE',
      entity: 'ServiceOrder',
      entityId: newOrder.id,
      newValues: { orderNumber: newOrder.orderNumber, totalAmount: finalAmount, totalPieces },
    });

    res.status(201).json(newOrder);
  } catch (err) {
    console.error('Erro ao criar OS:', err);
    res.status(500).json({ error: 'Erro ao criar ordem de serviço' });
  }
});

// Alteração de estado da OS (somente administrador)
serviceOrdersRouter.patch('/:id/status', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = req.user!;
    if (user.role !== 'ADMIN') {
      res.status(403).json({ error: 'Apenas administradores podem alterar o status da OS' });
      return;
    }

    const parseResult = statusChangeSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: firstZodError(parseResult.error) });
      return;
    }

    const id = getParam(req, 'id');
    const { nextStatus, reason } = parseResult.data;

    const os = await prisma.serviceOrder.findFirst({
      where: { id, companyId: user.companyId },
    });

    if (!os) {
      res.status(404).json({ error: 'Ordem de serviço não encontrada' });
      return;
    }

    if (os.status === nextStatus) {
      res.json(os);
      return;
    }

    if (!canTransitionOS(os.status, nextStatus)) {
      res.status(400).json({
        error: `Transição inválida: não é permitido mudar de "${os.status}" para "${nextStatus}"`,
      });
      return;
    }

    const updated = await prisma.serviceOrder.update({
      where: { id },
      data: { status: nextStatus },
    });

    await prisma.orderStatusHistory.create({
      data: {
        serviceOrderId: id,
        fromStatus: os.status,
        toStatus: nextStatus,
        reason: reason || null,
        changedBy: user.name,
      },
    });

    if (nextStatus === OS_STATUS.CANCELADA) {
      // Links de aceite deixam de valer e pagamentos sem baixa são cancelados
      await prisma.acceptanceToken.updateMany({
        where: { serviceOrderId: id, revoked: false },
        data: { revoked: true },
      });
      await prisma.payment.updateMany({
        where: { serviceOrderId: id, paidAmount: 0, status: { not: 'CANCELADO' } },
        data: { status: 'CANCELADO', remainingAmount: 0 },
      });
    }

    if (['FINALIZADA', 'PARCIALMENTE_ENTREGUE', 'CONFERENCIA'].includes(nextStatus)) {
      await ensurePaymentForOrder(id);
      if (['FINALIZADA', 'CONFERENCIA'].includes(nextStatus)) {
        await syncPaymentFromApprovedItems(id);
      }
    }

    await logAudit({
      req,
      action: 'STATUS_CHANGE',
      entity: 'ServiceOrder',
      entityId: id,
      oldValues: { status: os.status },
      newValues: { status: nextStatus, reason },
    });

    res.json(updated);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao alterar status da OS' });
  }
});

// Edição com Proteção de Versionamento Contratual (Item 29)
serviceOrdersRouter.put('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    if (req.user!.role !== 'ADMIN') {
      res.status(403).json({ error: 'Apenas administradores podem editar ordens de serviço' });
      return;
    }

    const parseResult = updateServiceOrderSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: firstZodError(parseResult.error) });
      return;
    }

    const id = getParam(req, 'id');
    const { dueDate, notes, items } = parseResult.data;

    const existing = await prisma.serviceOrder.findFirst({
      where: { id, companyId: req.user!.companyId },
      include: { items: true, deliveries: { select: { id: true } } },
    });

    if (!existing) {
      res.status(404).json({ error: 'OS não encontrada' });
      return;
    }

    if (['FINALIZADA', 'CANCELADA'].includes(existing.status)) {
      res.status(400).json({ error: 'Não é permitido alterar uma OS finalizada ou cancelada' });
      return;
    }

    const hasProgress =
      existing.deliveries.length > 0 || existing.items.some((it) => it.quantityProduced > 0);

    if (items && hasProgress) {
      res.status(400).json({
        error: 'A OS já possui produção ou entregas registradas; os itens não podem mais ser alterados',
      });
      return;
    }

    const pricingModel = parseResult.data.pricingModel ?? existing.pricingModel;
    const fixedPriceAmount =
      parseResult.data.fixedPriceAmount !== undefined ? parseResult.data.fixedPriceAmount : existing.fixedPriceAmount;

    const wasAccepted =
      existing.requiresAcceptance &&
      ['ACEITA', 'EM_PRODUCAO', 'PARCIALMENTE_ENTREGUE', 'CONFERENCIA'].includes(existing.status);
    let newVersion = existing.version;
    let newStatus = existing.status;

    // Regra anti-fraude: se já aceita, qualquer alteração contratual exige novo aceite
    if (wasAccepted) {
      newVersion += 1;
      newStatus = OS_STATUS.AGUARDANDO_ACEITE;
    }

    let totalPieces = existing.totalPieces;
    let computedAmount = existing.items.reduce((sum, it) => sum + it.totalPrice, 0);

    const updated = await prisma.$transaction(async (tx) => {
      if (items) {
        totalPieces = 0;
        computedAmount = 0;
        const formattedItems = items.map((it) => {
          const itemTotal = it.quantityRequested * it.unitPrice;
          totalPieces += it.quantityRequested;
          computedAmount += itemTotal;
          return {
            serviceOrderId: id,
            productId: it.productId || null,
            productName: it.productName,
            description: it.description || null,
            quantityRequested: it.quantityRequested,
            unitPrice: it.unitPrice,
            totalPrice: itemTotal,
          };
        });
        await tx.serviceOrderItem.deleteMany({ where: { serviceOrderId: id } });
        await tx.serviceOrderItem.createMany({ data: formattedItems });
      }

      const finalAmount =
        pricingModel === 'FIXED_PRICE' && fixedPriceAmount != null ? fixedPriceAmount : computedAmount;

      if (wasAccepted) {
        await tx.acceptanceToken.updateMany({
          where: { serviceOrderId: id, revoked: false },
          data: { revoked: true },
        });
        await tx.orderStatusHistory.create({
          data: {
            serviceOrderId: id,
            fromStatus: existing.status,
            toStatus: newStatus,
            changedBy: req.user!.name,
            reason: `Alteração contratual pós-aceite (Versão ${newVersion}). Necessário novo aceite da costureira.`,
          },
        });
      }

      return tx.serviceOrder.update({
        where: { id },
        data: {
          dueDate: dueDate ? new Date(dueDate) : existing.dueDate,
          notes: notes !== undefined ? notes : existing.notes,
          pricingModel,
          fixedPriceAmount: pricingModel === 'FIXED_PRICE' ? fixedPriceAmount : null,
          totalPieces,
          totalAmount: finalAmount,
          version: newVersion,
          status: newStatus,
        },
      });
    });

    // Mantém o pagamento previsto alinhado ao novo valor (enquanto não houve baixa)
    await prisma.payment.updateMany({
      where: { serviceOrderId: id, status: 'PENDENTE', paidAmount: 0 },
      data: {
        expectedAmount: updated.totalAmount,
        calculatedAmount: updated.totalAmount,
        remainingAmount: updated.totalAmount,
      },
    });

    await logAudit({
      req,
      action: 'UPDATE',
      entity: 'ServiceOrder',
      entityId: id,
      oldValues: { version: existing.version, totalAmount: existing.totalAmount },
      newValues: { version: newVersion, totalAmount: updated.totalAmount, status: newStatus },
    });

    res.json(updated);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao atualizar OS' });
  }
});

// PDF da OS (documento estilo nota) — ?precos=0 oculta os valores
serviceOrdersRouter.get('/:id/pdf', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = req.user!;
    const id = getParam(req, 'id');

    if (user.role === 'COSTUREIRA' && !user.thirdPartyId) {
      res.status(404).json({ error: 'Ordem de serviço não encontrada' });
      return;
    }

    const os = await prisma.serviceOrder.findFirst({
      where: {
        id,
        companyId: user.companyId,
        ...(user.role === 'COSTUREIRA' ? { thirdPartyId: user.thirdPartyId! } : {}),
      },
      include: {
        company: true,
        thirdParty: true,
        createdByUser: { select: { name: true } },
        items: { include: { product: { select: { sku: true } } }, orderBy: { createdAt: 'asc' } },
        payments: true,
      },
    });

    if (!os) {
      res.status(404).json({ error: 'Ordem de serviço não encontrada' });
      return;
    }

    const showPrices = !['0', 'false', 'nao', 'não'].includes(String(req.query.precos ?? '1').toLowerCase());

    // Imagens dos produtos (JPG/PNG) para miniaturas no PDF
    const productIds = [...new Set(os.items.map((it) => it.productId).filter(Boolean))] as string[];
    const images = new Map<string, Buffer>();
    if (productIds.length) {
      const attachments = await prisma.productAttachment.findMany({
        where: { productId: { in: productIds }, kind: 'IMAGE', mimeType: { in: ['image/jpeg', 'image/png'] } },
        select: { productId: true, data: true },
      });
      for (const a of attachments) images.set(a.productId, Buffer.from(a.data));
    }

    const pdf = await buildOrderPdf(os, { showPrices, images });
    const fileName = `OS-${String(os.orderNumber).padStart(6, '0')}${showPrices ? '' : '-sem-valores'}.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', String(pdf.length));
    res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${fileName}"`);
    res.end(pdf);
  } catch (err) {
    console.error('Erro ao gerar PDF da OS:', err);
    res.status(500).json({ error: 'Erro ao gerar PDF da OS' });
  }
});
