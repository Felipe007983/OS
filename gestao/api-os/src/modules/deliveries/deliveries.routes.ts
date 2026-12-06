import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { authenticateToken, requireAdmin } from '../../middlewares/auth.middleware.js';
import { logAudit } from '../../middlewares/audit.service.js';
import { OS_STATUS } from '../../shared/stateMachine.js';
import { ensurePaymentForOrder, syncPaymentFromApprovedItems } from '../../shared/payment.service.js';
import { getParam } from '../../shared/params.js';
import { nullableText, firstZodError } from '../../shared/zod.js';

export const deliveriesRouter = Router();

deliveriesRouter.use(authenticateToken);

/** Status em que é permitido registrar remessas. */
const DELIVERY_STATUSES: string[] = [
  OS_STATUS.ACEITA,
  OS_STATUS.EM_PRODUCAO,
  OS_STATUS.PARCIALMENTE_ENTREGUE,
  OS_STATUS.CONFERENCIA,
];

const createDeliverySchema = z.object({
  serviceOrderId: z.string().uuid('OS inválida'),
  notes: nullableText(),
  receiptPhotoUrl: nullableText(),
  items: z.array(
    z.object({
      serviceOrderItemId: z.string().uuid('Item inválido'),
      quantityDelivered: z.coerce.number().int().positive('Quantidade entregue deve ser maior que zero'),
    })
  ).min(1, 'Informe ao menos um item entregue'),
});

const conferenceDeliverySchema = z.object({
  items: z.array(
    z.object({
      deliveryItemId: z.string().uuid(),
      quantityApproved: z.coerce.number().int().min(0, 'Quantidade aprovada inválida'),
      quantityRejected: z.coerce.number().int().min(0, 'Quantidade rejeitada inválida'),
      rejectionReason: nullableText(),
    })
  ).min(1, 'Informe a conferência de ao menos um item'),
  notes: nullableText(),
  finalizeOrderIfComplete: z.boolean().optional(),
});

/** Quantidade ainda pendente de entrega (rejeitadas voltam a ficar pendentes). */
function pendingToDeliver(item: { quantityRequested: number; quantityDelivered: number; quantityRejected: number }) {
  return Math.max(0, item.quantityRequested - item.quantityDelivered + item.quantityRejected);
}

// Registrar Remessa de Entrega (pela costureira ou pelo admin)
deliveriesRouter.post('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const parseResult = createDeliverySchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: firstZodError(parseResult.error) });
      return;
    }

    const { serviceOrderId, notes, receiptPhotoUrl, items } = parseResult.data;
    const user = req.user!;

    const os = await prisma.serviceOrder.findFirst({
      where: { id: serviceOrderId, companyId: user.companyId },
      include: { items: true, deliveries: { select: { deliveryNumber: true } } },
    });

    if (!os) {
      res.status(404).json({ error: 'Ordem de serviço não encontrada' });
      return;
    }

    if (user.role === 'COSTUREIRA' && (!user.thirdPartyId || os.thirdPartyId !== user.thirdPartyId)) {
      res.status(403).json({ error: 'Acesso negado a esta OS' });
      return;
    }

    if (!DELIVERY_STATUSES.includes(os.status)) {
      res.status(400).json({ error: 'Entregas só podem ser registradas em OS aceitas e em andamento' });
      return;
    }

    // Agrupa quantidades por item e valida
    const totals = new Map<string, number>();
    for (const it of items) {
      totals.set(it.serviceOrderItemId, (totals.get(it.serviceOrderItemId) || 0) + it.quantityDelivered);
    }
    for (const [itemId, qty] of totals) {
      const osItem = os.items.find((i) => i.id === itemId);
      if (!osItem) {
        res.status(400).json({ error: 'Item informado não pertence a esta OS' });
        return;
      }
      const pending = pendingToDeliver(osItem);
      if (qty > pending) {
        res.status(400).json({
          error: `"${osItem.productName}": quantidade excede o pendente de entrega (${pending})`,
        });
        return;
      }
    }

    const deliveryNumber = os.deliveries.reduce((max, d) => Math.max(max, d.deliveryNumber), 0) + 1;
    const totalPieces = items.reduce((s, i) => s + i.quantityDelivered, 0);
    const nextStatus = OS_STATUS.PARCIALMENTE_ENTREGUE;

    const delivery = await prisma.$transaction(async (tx) => {
      const created = await tx.delivery.create({
        data: {
          serviceOrderId,
          deliveryNumber,
          notes,
          receiptPhotoUrl,
          status: 'AGUARDANDO_CONFERENCIA',
          items: {
            create: [...totals.entries()].map(([serviceOrderItemId, quantityDelivered]) => ({
              serviceOrderItemId,
              quantityDelivered,
            })),
          },
        },
        include: { items: true },
      });

      for (const [itemId, qty] of totals) {
        await tx.serviceOrderItem.update({
          where: { id: itemId },
          data: { quantityDelivered: { increment: qty } },
        });
      }

      if (os.status !== nextStatus) {
        await tx.serviceOrder.update({ where: { id: os.id }, data: { status: nextStatus } });
      }

      await tx.orderStatusHistory.create({
        data: {
          serviceOrderId: os.id,
          fromStatus: os.status,
          toStatus: nextStatus,
          changedBy: user.name,
          reason: `Remessa de entrega #${deliveryNumber} registrada com ${totalPieces} peças.`,
        },
      });

      return created;
    });

    await ensurePaymentForOrder(serviceOrderId);

    await logAudit({
      req,
      action: 'DELIVERY_CREATED',
      entity: 'Delivery',
      entityId: delivery.id,
      newValues: { deliveryNumber, totalPieces },
    });

    res.status(201).json(delivery);
  } catch (err) {
    console.error('Erro ao registrar entrega:', err);
    res.status(500).json({ error: 'Erro ao registrar entrega' });
  }
});

// Conferência de Entrega (exclusivo Administrador - Item 14)
deliveriesRouter.post('/:deliveryId/conference', requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const deliveryId = getParam(req, 'deliveryId');
    const user = req.user!;

    const parseResult = conferenceDeliverySchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: firstZodError(parseResult.error) });
      return;
    }

    const { items, notes, finalizeOrderIfComplete } = parseResult.data;

    const delivery = await prisma.delivery.findFirst({
      where: { id: deliveryId, serviceOrder: { companyId: user.companyId } },
      include: { items: { include: { serviceOrderItem: true } }, serviceOrder: true },
    });

    if (!delivery) {
      res.status(404).json({ error: 'Entrega não encontrada' });
      return;
    }

    if (delivery.status !== 'AGUARDANDO_CONFERENCIA') {
      res.status(400).json({ error: 'Esta remessa já foi conferida' });
      return;
    }

    if (['FINALIZADA', 'CANCELADA'].includes(delivery.serviceOrder.status)) {
      res.status(400).json({ error: 'A OS desta remessa está finalizada ou cancelada' });
      return;
    }

    // Todos os itens da remessa precisam ser conferidos
    for (const di of delivery.items) {
      const conf = items.find((i) => i.deliveryItemId === di.id);
      if (!conf) {
        res.status(400).json({ error: `Informe a conferência de "${di.serviceOrderItem.productName}"` });
        return;
      }
      if (conf.quantityApproved + conf.quantityRejected > di.quantityDelivered) {
        res.status(400).json({
          error: `"${di.serviceOrderItem.productName}": aprovadas + rejeitadas não pode passar de ${di.quantityDelivered}`,
        });
        return;
      }
      if (conf.quantityRejected > 0 && !conf.rejectionReason) {
        res.status(400).json({ error: `Informe o motivo da rejeição de "${di.serviceOrderItem.productName}"` });
        return;
      }
    }

    let hasDivergence = false;

    await prisma.$transaction(async (tx) => {
      for (const di of delivery.items) {
        const conf = items.find((i) => i.deliveryItemId === di.id)!;
        // Peças não contabilizadas (nem aprovadas nem rejeitadas) voltam a ficar pendentes de entrega
        const missing = di.quantityDelivered - (conf.quantityApproved + conf.quantityRejected);
        if (missing !== 0 || conf.quantityRejected > 0) hasDivergence = true;

        await tx.deliveryItem.update({
          where: { id: di.id },
          data: {
            quantityApproved: conf.quantityApproved,
            quantityRejected: conf.quantityRejected,
            rejectionReason: conf.rejectionReason,
          },
        });

        await tx.serviceOrderItem.update({
          where: { id: di.serviceOrderItemId },
          data: {
            quantityApproved: { increment: conf.quantityApproved },
            quantityRejected: { increment: conf.quantityRejected },
            quantityDelivered: { decrement: missing },
            ...(conf.rejectionReason ? { rejectionReason: conf.rejectionReason } : {}),
          },
        });
      }

      await tx.delivery.update({
        where: { id: deliveryId },
        data: {
          status: hasDivergence ? 'DIVERGENCIA' : 'CONFERIDO',
          conferencedAt: new Date(),
          conferencedBy: user.name,
          notes: notes ?? delivery.notes,
        },
      });
    });

    const deliveryStatus = hasDivergence ? 'DIVERGENCIA' : 'CONFERIDO';

    // Recalcula totais da OS
    const freshOS = await prisma.serviceOrder.findUnique({
      where: { id: delivery.serviceOrderId },
      include: { items: true, deliveries: { select: { status: true } } },
    });

    let finalized = false;

    if (freshOS) {
      await syncPaymentFromApprovedItems(freshOS.id);

      const totalApprovedPieces = freshOS.items.reduce((s, it) => s + it.quantityApproved, 0);
      const allApproved = freshOS.items.every((it) => it.quantityApproved >= it.quantityRequested);
      const pendingConference = freshOS.deliveries.some((d) => d.status === 'AGUARDANDO_CONFERENCIA');

      // Finaliza somente quando todas as peças foram aprovadas e não há remessas pendentes
      if (allApproved && !pendingConference && finalizeOrderIfComplete !== false) {
        finalized = true;
        await prisma.serviceOrder.update({
          where: { id: freshOS.id },
          data: { status: OS_STATUS.FINALIZADA },
        });
        await prisma.orderStatusHistory.create({
          data: {
            serviceOrderId: freshOS.id,
            fromStatus: freshOS.status,
            toStatus: OS_STATUS.FINALIZADA,
            changedBy: user.name,
            reason: `Conferência concluída. OS finalizada com ${totalApprovedPieces} peças aprovadas.`,
          },
        });
        await syncPaymentFromApprovedItems(freshOS.id);
      } else if (freshOS.status !== OS_STATUS.CONFERENCIA) {
        await prisma.serviceOrder.update({
          where: { id: freshOS.id },
          data: { status: OS_STATUS.CONFERENCIA },
        });
        await prisma.orderStatusHistory.create({
          data: {
            serviceOrderId: freshOS.id,
            fromStatus: freshOS.status,
            toStatus: OS_STATUS.CONFERENCIA,
            changedBy: user.name,
            reason: `Remessa #${delivery.deliveryNumber} conferida${hasDivergence ? ' com divergência' : ''}.`,
          },
        });
      }
    }

    await logAudit({
      req,
      action: 'CONFERENCE_DELIVERY',
      entity: 'Delivery',
      entityId: delivery.id,
      newValues: { status: deliveryStatus, hasDivergence, finalized },
    });

    res.json({ message: 'Conferência realizada com sucesso', status: deliveryStatus, finalized });
  } catch (err) {
    console.error('Erro na conferência:', err);
    res.status(500).json({ error: 'Erro ao processar conferência' });
  }
});
