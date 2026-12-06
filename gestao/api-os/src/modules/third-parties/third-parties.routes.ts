import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { authenticateToken, requireAdmin } from '../../middlewares/auth.middleware.js';
import { logAudit } from '../../middlewares/audit.service.js';
import { getParam } from '../../shared/params.js';
import { optionalString, nullableText, nullableEmail, emptyToNull, firstZodError } from '../../shared/zod.js';

export const thirdPartiesRouter = Router();

thirdPartiesRouter.use(authenticateToken);

const baseThirdPartyFields = {
  name: z.string().trim().min(2, 'Nome é obrigatório'),
  cpfCnpj: nullableText(),
  phone: nullableText(),
  whatsapp: z.string().trim().min(8, 'WhatsApp é obrigatório (mínimo 8 dígitos)'),
  email: nullableEmail(),
  city: nullableText(),
  state: z.preprocess(emptyToNull, z.string().max(2, 'UF deve ter 2 letras').nullable().optional()),
  address: nullableText(),
  pixKey: nullableText(),
  pixType: nullableText(),
  bankInfo: nullableText(),
  notes: nullableText(),
};

const createThirdPartySchema = z.object({
  ...baseThirdPartyFields,
  createLogin: z.boolean().optional(),
  loginPassword: optionalString(6, 'Senha deve ter no mínimo 6 caracteres'),
}).superRefine((data, ctx) => {
  if (!data.createLogin) return;
  if (!data.email) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'E-mail é obrigatório para criar login de acesso',
      path: ['email'],
    });
  }
  if (!data.loginPassword) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Senha deve ter no mínimo 6 caracteres',
      path: ['loginPassword'],
    });
  }
});

const updateThirdPartySchema = z.object({
  ...baseThirdPartyFields,
  status: z.enum(['ATIVO', 'INATIVO']).optional(),
}).partial();

// Listagem com métricas acumuladas da tabela da Costureira (item 3)
thirdPartiesRouter.get('/', requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const companyId = req.user!.companyId;
    const search = req.query.search as string | undefined;
    const status = req.query.status as string | undefined;

    const where: any = { companyId };
    if (status && status !== 'TODOS') {
      where.status = status;
    }
    if (search?.trim()) {
      const term = search.trim();
      where.OR = [
        { name: { contains: term, mode: 'insensitive' } },
        { whatsapp: { contains: term } },
        { city: { contains: term, mode: 'insensitive' } },
        { cpfCnpj: { contains: term } },
        { email: { contains: term, mode: 'insensitive' } },
      ];
    }

    const thirdParties = await prisma.thirdParty.findMany({
      where,
      include: {
        user: { select: { id: true, email: true, status: true, lastLoginAt: true } },
        serviceOrders: {
          select: {
            id: true,
            status: true,
            dueDate: true,
            totalPieces: true,
            totalAmount: true,
            items: {
              select: {
                quantityProduced: true,
                quantityDelivered: true,
                quantityApproved: true,
              },
            },
          },
        },
        payments: {
          select: {
            status: true,
            calculatedAmount: true,
            paidAmount: true,
            remainingAmount: true,
          },
        },
      },
      orderBy: { name: 'asc' },
    });

    const now = new Date();

    const formatted = thirdParties.map((tp) => {
      let openOrders = 0;
      let inProductionOrders = 0;
      let delayedOrders = 0;
      let totalPiecesProduced = 0;

      tp.serviceOrders.forEach((os) => {
        if (['RASCUNHO', 'AGUARDANDO_ACEITE', 'ACEITA'].includes(os.status)) {
          openOrders++;
        }
        if (['EM_PRODUCAO', 'PARCIALMENTE_ENTREGUE', 'CONFERENCIA'].includes(os.status)) {
          inProductionOrders++;
        }
        if (!['FINALIZADA', 'CANCELADA'].includes(os.status) && new Date(os.dueDate) < now) {
          delayedOrders++;
        }
        os.items.forEach((item) => {
          totalPiecesProduced += item.quantityProduced;
        });
      });

      let totalToPay = 0;
      let totalPaid = 0;
      tp.payments.forEach((p) => {
        if (p.status !== 'CANCELADO') {
          totalToPay += p.remainingAmount;
          totalPaid += p.paidAmount;
        }
      });

      return {
        id: tp.id,
        name: tp.name,
        cpfCnpj: tp.cpfCnpj,
        phone: tp.phone,
        whatsapp: tp.whatsapp,
        email: tp.email,
        city: tp.city,
        state: tp.state,
        address: tp.address,
        pixKey: tp.pixKey,
        pixType: tp.pixType,
        bankInfo: tp.bankInfo,
        notes: tp.notes,
        status: tp.status,
        hasLogin: !!tp.userId,
        userEmail: tp.user?.email || null,
        metrics: {
          openOrders,
          inProductionOrders,
          delayedOrders,
          totalPiecesProduced,
          totalToPay,
          totalPaid,
        },
      };
    });

    res.json(formatted);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao listar terceiros/costureiras' });
  }
});

// Detalhes de uma costureira específica
thirdPartiesRouter.get('/:id', requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req, 'id');
    const thirdParty = await prisma.thirdParty.findFirst({
      where: { id, companyId: req.user!.companyId },
      include: {
        user: { select: { id: true, email: true, status: true, lastLoginAt: true } },
        serviceOrders: {
          orderBy: { createdAt: 'desc' },
          take: 20,
        },
        payments: {
          orderBy: { createdAt: 'desc' },
          take: 20,
        },
      },
    });

    if (!thirdParty) {
      res.status(404).json({ error: 'Costureira não encontrada' });
      return;
    }

    res.json(thirdParty);
  } catch (err) {
    res.status(500).json({ error: 'Erro ao carregar dados da costureira' });
  }
});

// Criar Costureira
thirdPartiesRouter.post('/', requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const parseResult = createThirdPartySchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: firstZodError(parseResult.error) });
      return;
    }

    const data = parseResult.data;
    const companyId = req.user!.companyId;

    if (data.createLogin && data.email) {
      const existingUser = await prisma.user.findUnique({ where: { email: data.email } });
      if (existingUser) {
        res.status(400).json({ error: 'Já existe um usuário cadastrado com este e-mail' });
        return;
      }
    }

    const passwordHash =
      data.createLogin && data.loginPassword ? await bcrypt.hash(data.loginPassword, 10) : null;

    const thirdParty = await prisma.$transaction(async (tx) => {
      let userId: string | null = null;
      if (passwordHash && data.email) {
        const newUser = await tx.user.create({
          data: {
            companyId,
            name: data.name,
            email: data.email,
            passwordHash,
            role: 'COSTUREIRA',
            phone: data.phone,
            whatsapp: data.whatsapp,
            address: data.address,
          },
        });
        userId = newUser.id;
      }

      return tx.thirdParty.create({
        data: {
          companyId,
          userId,
          name: data.name,
          cpfCnpj: data.cpfCnpj,
          phone: data.phone,
          whatsapp: data.whatsapp,
          email: data.email,
          city: data.city,
          state: data.state?.toUpperCase() ?? null,
          address: data.address,
          pixKey: data.pixKey,
          pixType: data.pixType,
          bankInfo: data.bankInfo,
          notes: data.notes,
        },
      });
    });

    await logAudit({
      req,
      action: 'CREATE',
      entity: 'ThirdParty',
      entityId: thirdParty.id,
      newValues: { name: thirdParty.name, whatsapp: thirdParty.whatsapp },
    });

    res.status(201).json(thirdParty);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao cadastrar costureira' });
  }
});

// Atualizar Costureira
thirdPartiesRouter.put('/:id', requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req, 'id');
    const companyId = req.user!.companyId;

    const existing = await prisma.thirdParty.findFirst({
      where: { id, companyId },
    });

    if (!existing) {
      res.status(404).json({ error: 'Costureira não encontrada' });
      return;
    }

    const parseResult = updateThirdPartySchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: firstZodError(parseResult.error) });
      return;
    }
    const data = parseResult.data;
    if (data.state) data.state = data.state.toUpperCase();

    const updated = await prisma.thirdParty.update({
      where: { id },
      data,
    });

    await logAudit({
      req,
      action: 'UPDATE',
      entity: 'ThirdParty',
      entityId: id,
      oldValues: existing,
      newValues: updated,
    });

    res.json(updated);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao atualizar costureira' });
  }
});
