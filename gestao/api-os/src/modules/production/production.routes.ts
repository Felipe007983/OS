import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { authenticateToken } from '../../middlewares/auth.middleware.js';
import { logAudit } from '../../middlewares/audit.service.js';
import { OS_STATUS } from '../../shared/stateMachine.js';
import { nullableText, firstZodError } from '../../shared/zod.js';

export const productionRouter = Router();

productionRouter.use(authenticateToken);

/** Status em que é permitido apontar produção. */
const PRODUCTION_STATUSES: string[] = [
  OS_STATUS.ACEITA,
  OS_STATUS.EM_PRODUCAO,
  OS_STATUS.PARCIALMENTE_ENTREGUE,
  OS_STATUS.CONFERENCIA,
];

const recordProductionSchema = z.object({
  serviceOrderItemId: z.string().uuid('Selecione o item da OS'),
  quantity: z.coerce.number().int('Quantidade deve ser inteira').positive('Quantidade deve ser maior que zero'),
  notes: nullableText(),
});

productionRouter.post('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const parseResult = recordProductionSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: firstZodError(parseResult.error) });
      return;
    }

    const { serviceOrderItemId, quantity, notes } = parseResult.data;
    const user = req.user!;

    const item = await prisma.serviceOrderItem.findUnique({
      where: { id: serviceOrderItemId },
      include: { serviceOrder: true },
    });

    if (!item || item.serviceOrder.companyId !== user.companyId) {
      res.status(404).json({ error: 'Item da OS não encontrado' });
      return;
    }

    const os = item.serviceOrder;

    if (user.role === 'COSTUREIRA' && (!user.thirdPartyId || os.thirdPartyId !== user.thirdPartyId)) {
      res.status(403).json({ error: 'Acesso negado a esta Ordem de Serviço' });
      return;
    }

    if (!PRODUCTION_STATUSES.includes(os.status)) {
      res.status(400).json({ error: 'A produção só pode ser apontada em OS aceitas e em andamento' });
      return;
    }

    // Peças rejeitadas na conferência podem ser refeitas
    const remaining = item.quantityRequested + item.quantityRejected - item.quantityProduced;
    if (quantity > remaining) {
      res.status(400).json({
        error: remaining > 0
          ? `Quantidade excede o restante a produzir (${remaining} peça${remaining === 1 ? '' : 's'})`
          : 'Este item já teve toda a quantidade produzida',
      });
      return;
    }

    const newProducedCount = item.quantityProduced + quantity;

    const record = await prisma.$transaction(async (tx) => {
      const created = await tx.productionRecord.create({
        data: { serviceOrderItemId, quantity, notes, recordedByUserId: user.id },
      });

      await tx.serviceOrderItem.update({
        where: { id: serviceOrderItemId },
        data: { quantityProduced: { increment: quantity } },
      });

      if (os.status === OS_STATUS.ACEITA) {
        await tx.serviceOrder.update({
          where: { id: os.id },
          data: { status: OS_STATUS.EM_PRODUCAO },
        });
        await tx.orderStatusHistory.create({
          data: {
            serviceOrderId: os.id,
            fromStatus: OS_STATUS.ACEITA,
            toStatus: OS_STATUS.EM_PRODUCAO,
            changedBy: user.name,
            reason: 'Início do apontamento de produção',
          },
        });
      }

      return created;
    });

    await logAudit({
      req,
      action: 'RECORD_PRODUCTION',
      entity: 'ProductionRecord',
      entityId: record.id,
      newValues: { item: item.productName, added: quantity, totalNow: newProducedCount },
    });

    res.status(201).json({
      message: 'Apontamento de produção registrado',
      record,
      itemTotalProduced: newProducedCount,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao registrar produção' });
  }
});
