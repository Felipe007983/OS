import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { prisma } from '../../config/database.js';
import { ENV } from '../../config/env.js';
import { authenticateToken, requireAdmin } from '../../middlewares/auth.middleware.js';
import { logAudit } from '../../middlewares/audit.service.js';
import { OS_STATUS } from '../../shared/stateMachine.js';
import { getParam } from '../../shared/params.js';
import { getClientIp, getUserAgent } from '../../shared/request.js';

export const acceptanceRouter = Router();

/** Status a partir dos quais é possível (re)enviar o link de aceite. */
const LINK_ALLOWED_STATUSES: string[] = [OS_STATUS.RASCUNHO, OS_STATUS.RECUSADA, OS_STATUS.AGUARDANDO_ACEITE];
/** Status já aceitos (ou posteriores ao aceite). */
const ACCEPTED_STATUSES: string[] = [
  OS_STATUS.ACEITA,
  OS_STATUS.EM_PRODUCAO,
  OS_STATUS.PARCIALMENTE_ENTREGUE,
  OS_STATUS.CONFERENCIA,
  OS_STATUS.FINALIZADA,
];

function formatOrderNumber(n: number) {
  return `#${String(n).padStart(6, '0')}`;
}

function respondInvalidStatus(res: Response, status: string) {
  if (ACCEPTED_STATUSES.includes(status)) {
    res.status(400).json({ error: 'Esta Ordem de Serviço já foi aceita anteriormente' });
  } else if (status === OS_STATUS.CANCELADA) {
    res.status(400).json({ error: 'Esta Ordem de Serviço foi cancelada' });
  } else if (status === OS_STATUS.RECUSADA) {
    res.status(400).json({ error: 'Esta Ordem de Serviço já foi recusada' });
  } else {
    res.status(400).json({ error: 'Esta Ordem de Serviço não está aguardando aceite' });
  }
}

/** Busca token válido (existente, não revogado e não expirado). */
async function findValidToken(token: string) {
  const record = await prisma.acceptanceToken.findUnique({
    where: { token },
    include: {
      serviceOrder: { include: { items: true, thirdParty: true } },
    },
  });
  if (!record || record.revoked || new Date() > record.expiresAt) return null;
  return record;
}

async function registerAcceptance(params: {
  req: Request;
  os: { id: string; status: string; version: number; companyId: string };
  acceptanceType: 'LOGIN' | 'PUBLIC_LINK';
  acceptedTerms: string;
  snapshotData: string;
  changedBy: string;
  reason: string;
  tokenId?: string;
  tokenUsed?: string;
  userId?: string;
}) {
  const { req, os } = params;
  const ip = getClientIp(req);
  const userAgent = getUserAgent(req);
  const now = new Date();

  await prisma.$transaction([
    prisma.serviceOrder.update({
      where: { id: os.id },
      data: {
        status: OS_STATUS.ACEITA,
        acceptedAt: now,
        acceptedIp: ip,
        acceptedUserAgent: userAgent,
        acceptanceType: params.acceptanceType,
      },
    }),
    prisma.acceptanceToken.updateMany({
      where: params.tokenId ? { id: params.tokenId } : { serviceOrderId: os.id, revoked: false, usedAt: null },
      data: { usedAt: now },
    }),
    prisma.acceptanceRecord.create({
      data: {
        serviceOrderId: os.id,
        version: os.version,
        action: 'ACEITO',
        acceptedTerms: params.acceptedTerms,
        snapshotData: params.snapshotData,
        ipAddress: ip,
        userAgent,
        tokenUsed: params.tokenUsed,
      },
    }),
    prisma.orderStatusHistory.create({
      data: {
        serviceOrderId: os.id,
        fromStatus: os.status,
        toStatus: OS_STATUS.ACEITA,
        changedBy: params.changedBy,
        reason: params.reason,
      },
    }),
  ]);

  await logAudit({
    req,
    companyId: os.companyId,
    userId: params.userId,
    action: 'ACCEPT_OS',
    entity: 'ServiceOrder',
    entityId: os.id,
    newValues: { status: 'ACEITA', method: params.acceptanceType, acceptedIp: ip },
  });
}

async function registerRejection(params: {
  req: Request;
  os: { id: string; status: string; version: number; companyId: string };
  reason: string;
  snapshotData: string;
  changedBy: string;
  tokenUsed?: string;
  userId?: string;
}) {
  const { req, os } = params;
  const ip = getClientIp(req);
  const userAgent = getUserAgent(req);

  await prisma.$transaction([
    prisma.serviceOrder.update({
      where: { id: os.id },
      data: { status: OS_STATUS.RECUSADA },
    }),
    prisma.acceptanceRecord.create({
      data: {
        serviceOrderId: os.id,
        version: os.version,
        action: 'RECUSADO',
        rejectionReason: params.reason,
        acceptedTerms: 'Recusa formalizada pela costureira.',
        snapshotData: params.snapshotData,
        ipAddress: ip,
        userAgent,
        tokenUsed: params.tokenUsed,
      },
    }),
    prisma.orderStatusHistory.create({
      data: {
        serviceOrderId: os.id,
        fromStatus: os.status,
        toStatus: OS_STATUS.RECUSADA,
        changedBy: params.changedBy,
        reason: `OS recusada: ${params.reason}`,
      },
    }),
  ]);

  await logAudit({
    req,
    companyId: os.companyId,
    userId: params.userId,
    action: 'REJECT_OS',
    entity: 'ServiceOrder',
    entityId: os.id,
    newValues: { status: 'RECUSADA', reason: params.reason, ip },
  });
}

function buildTermsText(os: { orderNumber: number; totalAmount: number; dueDate: Date; totalPieces: number }) {
  return `Declaro que analisei a Ordem de Serviço ${formatOrderNumber(os.orderNumber)} no valor de ${os.totalAmount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}, com prazo limite de entrega para ${new Date(os.dueDate).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })} e comprometo-me a realizar a confecção das ${os.totalPieces} peças conforme padrão acordado.`;
}

// -------------------------------------------------------------
// ROTA AUTENTICADA (ADMIN): Gerar Link de Aceite (WhatsApp)
// -------------------------------------------------------------
acceptanceRouter.post('/generate-link/:orderId', authenticateToken, requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const orderId = getParam(req, 'orderId');
    const user = req.user!;

    const os = await prisma.serviceOrder.findFirst({
      where: { id: orderId, companyId: user.companyId },
      include: { thirdParty: true, items: true },
    });

    if (!os) {
      res.status(404).json({ error: 'Ordem de serviço não encontrada' });
      return;
    }

    if (!LINK_ALLOWED_STATUSES.includes(os.status)) {
      res.status(400).json({ error: 'Só é possível enviar link para OS em rascunho, recusada ou aguardando aceite' });
      return;
    }

    if (os.items.length === 0) {
      res.status(400).json({ error: 'A OS não possui itens' });
      return;
    }

    // Revoga tokens ativos anteriores para esta OS
    await prisma.acceptanceToken.updateMany({
      where: { serviceOrderId: orderId, revoked: false },
      data: { revoked: true },
    });

    const token = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7); // 7 dias de validade

    const snapshotJson = JSON.stringify({
      orderNumber: os.orderNumber,
      thirdPartyName: os.thirdParty.name,
      totalPieces: os.totalPieces,
      totalAmount: os.totalAmount,
      pricingModel: os.pricingModel,
      dueDate: os.dueDate,
      version: os.version,
      items: os.items.map((i) => ({
        productName: i.productName,
        quantity: i.quantityRequested,
        unitPrice: i.unitPrice,
        total: i.totalPrice,
      })),
    });

    await prisma.acceptanceToken.create({
      data: { serviceOrderId: os.id, token, expiresAt, snapshotJson },
    });

    if (os.status !== OS_STATUS.AGUARDANDO_ACEITE) {
      await prisma.serviceOrder.update({
        where: { id: os.id },
        data: { status: OS_STATUS.AGUARDANDO_ACEITE, sentAt: new Date() },
      });

      await prisma.orderStatusHistory.create({
        data: {
          serviceOrderId: os.id,
          fromStatus: os.status,
          toStatus: OS_STATUS.AGUARDANDO_ACEITE,
          changedBy: user.name,
          reason: 'Link de aceite digital gerado e enviado para a costureira',
        },
      });
    } else {
      await prisma.serviceOrder.update({ where: { id: os.id }, data: { sentAt: new Date() } });
    }

    const publicUrl = `${ENV.APP_BASE_URL}/aceite/${token}`;
    const signUrl = `${ENV.APP_BASE_URL}/assinar/${token}`;
    const formattedAmount = os.totalAmount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const formattedDate = new Date(os.dueDate).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

    const rawMessage = `Olá, ${os.thirdParty.name}!\nVocê possui uma nova Ordem de Serviço disponível.\n\nOS: ${formatOrderNumber(os.orderNumber)}\nQuantidade: ${os.totalPieces} peças\nPrazo: ${formattedDate}\nValor: ${formattedAmount}\n\nPara assinar com seu usuário e senha:\n${signUrl}\n\nOu aceite direto pelo link:\n${publicUrl}\n\nAtenciosamente,\n${user.name}`;

    let cleanPhone = os.thirdParty.whatsapp.replace(/\D/g, '');
    if (!cleanPhone.startsWith('55') || cleanPhone.length <= 11) cleanPhone = `55${cleanPhone}`;
    const whatsappUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(rawMessage)}`;

    await logAudit({
      req,
      action: 'SEND_LINK',
      entity: 'ServiceOrder',
      entityId: os.id,
      newValues: { expiresAt },
    });

    res.json({ token, publicUrl, signUrl, whatsappUrl, rawMessage, expiresAt });
  } catch (err) {
    console.error('Erro ao gerar link de aceite:', err);
    res.status(500).json({ error: 'Erro ao gerar link de aceite' });
  }
});

// -------------------------------------------------------------
// ROTA PÚBLICA: Consultar OS através do Token (sem login)
// -------------------------------------------------------------
acceptanceRouter.get('/public/:token', async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getParam(req, 'token');

    const tokenRecord = await prisma.acceptanceToken.findUnique({
      where: { token },
      include: {
        serviceOrder: {
          include: {
            company: { select: { name: true, tradeName: true, phone: true, logoUrl: true } },
            thirdParty: { select: { id: true, name: true, whatsapp: true } },
            items: true,
          },
        },
      },
    });

    if (!tokenRecord) {
      res.status(404).json({ error: 'Link de aceite não encontrado ou inválido' });
      return;
    }

    if (tokenRecord.revoked) {
      res.status(410).json({ error: 'Este link foi cancelado ou substituído por uma nova versão da OS' });
      return;
    }

    if (new Date() > tokenRecord.expiresAt) {
      res.status(410).json({ error: 'Este link de aceite expirou. Solicite um novo link à empresa.' });
      return;
    }

    const os = tokenRecord.serviceOrder;

    res.json({
      token: tokenRecord.token,
      expiresAt: tokenRecord.expiresAt,
      alreadyAccepted: ACCEPTED_STATUSES.includes(os.status),
      canRespond: os.status === OS_STATUS.AGUARDANDO_ACEITE,
      currentStatus: os.status,
      order: {
        id: os.id,
        orderNumber: os.orderNumber,
        formattedNumber: formatOrderNumber(os.orderNumber),
        companyName: os.company.tradeName || os.company.name,
        companyPhone: os.company.phone,
        seamstressName: os.thirdParty.name,
        dueDate: os.dueDate,
        pricingModel: os.pricingModel,
        totalPieces: os.totalPieces,
        totalAmount: os.totalAmount,
        notes: os.notes,
        version: os.version,
        items: os.items.map((i) => ({
          productName: i.productName,
          description: i.description,
          quantity: i.quantityRequested,
          unitPrice: i.unitPrice,
          totalPrice: i.totalPrice,
        })),
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao consultar dados de aceite' });
  }
});

// -------------------------------------------------------------
// ROTA PÚBLICA: Aceitar OS via Token
// -------------------------------------------------------------
acceptanceRouter.post('/public/:token/accept', async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getParam(req, 'token');
    const tokenRecord = await findValidToken(token);

    if (!tokenRecord) {
      res.status(400).json({ error: 'Link inválido, expirado ou revogado' });
      return;
    }

    const os = tokenRecord.serviceOrder;
    if (os.status !== OS_STATUS.AGUARDANDO_ACEITE) {
      respondInvalidStatus(res, os.status);
      return;
    }

    await registerAcceptance({
      req,
      os,
      acceptanceType: 'PUBLIC_LINK',
      acceptedTerms: buildTermsText(os),
      snapshotData: tokenRecord.snapshotJson,
      changedBy: `Costureira: ${os.thirdParty.name}`,
      reason: 'Aceite digital efetuado via link público com registro de IP e evidência.',
      tokenId: tokenRecord.id,
      tokenUsed: token,
    });

    res.json({ message: 'Ordem de Serviço aceita com sucesso!', orderNumber: os.orderNumber });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao registrar aceite' });
  }
});

// -------------------------------------------------------------
// ROTA PÚBLICA: Recusar OS via Token
// -------------------------------------------------------------
acceptanceRouter.post('/public/:token/reject', async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getParam(req, 'token');
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';

    if (reason.length < 3) {
      res.status(400).json({ error: 'Por favor, informe o motivo da recusa' });
      return;
    }

    const tokenRecord = await findValidToken(token);
    if (!tokenRecord) {
      res.status(400).json({ error: 'Link inválido ou expirado' });
      return;
    }

    const os = tokenRecord.serviceOrder;
    if (os.status !== OS_STATUS.AGUARDANDO_ACEITE) {
      respondInvalidStatus(res, os.status);
      return;
    }

    await registerRejection({
      req,
      os,
      reason,
      snapshotData: tokenRecord.snapshotJson,
      changedBy: `Costureira: ${os.thirdParty.name}`,
      tokenUsed: token,
    });

    res.json({ message: 'Recusa registrada com sucesso' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao registrar recusa' });
  }
});

// -------------------------------------------------------------
// ROTA PÚBLICA: Assinar OS com login (usuário vinculado à costureira)
// -------------------------------------------------------------
acceptanceRouter.post('/public/:token/sign-with-login', async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getParam(req, 'token');
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'E-mail e senha são obrigatórios' });
      return;
    }

    const tokenRecord = await findValidToken(token);
    if (!tokenRecord) {
      res.status(400).json({ error: 'Link inválido, expirado ou revogado' });
      return;
    }

    const os = tokenRecord.serviceOrder;
    if (os.status !== OS_STATUS.AGUARDANDO_ACEITE) {
      respondInvalidStatus(res, os.status);
      return;
    }

    const user = await prisma.user.findUnique({
      where: { email },
      include: { thirdParty: true },
    });

    if (!user || user.status !== 'ATIVO' || !(await bcrypt.compare(password, user.passwordHash))) {
      res.status(401).json({ error: 'Credenciais inválidas ou usuário inativo' });
      return;
    }

    if (user.thirdParty?.id !== os.thirdPartyId) {
      res.status(403).json({ error: 'Este usuário não está autorizado a assinar esta Ordem de Serviço' });
      return;
    }

    await registerAcceptance({
      req,
      os,
      acceptanceType: 'LOGIN',
      acceptedTerms: `Assinatura digital realizada por ${user.name} (${user.email}) via link com autenticação. ${buildTermsText(os)}`,
      snapshotData: tokenRecord.snapshotJson,
      changedBy: user.name,
      reason: 'Assinatura digital via link com login',
      tokenId: tokenRecord.id,
      tokenUsed: token,
      userId: user.id,
    });

    res.json({ message: 'Ordem de Serviço assinada com sucesso!', orderNumber: os.orderNumber });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao assinar ordem de serviço' });
  }
});

/** Carrega OS da costureira logada (aceite/recusa pelo painel). */
async function loadSeamstressOrder(req: Request, res: Response) {
  const user = req.user!;
  if (user.role !== 'COSTUREIRA' || !user.thirdPartyId) {
    res.status(403).json({ error: 'Apenas a costureira responsável pode responder esta OS' });
    return null;
  }

  const os = await prisma.serviceOrder.findFirst({
    where: { id: getParam(req, 'orderId'), companyId: user.companyId, thirdPartyId: user.thirdPartyId },
    include: { items: true },
  });

  if (!os) {
    res.status(404).json({ error: 'OS não encontrada' });
    return null;
  }

  if (os.status !== OS_STATUS.AGUARDANDO_ACEITE) {
    respondInvalidStatus(res, os.status);
    return null;
  }

  return os;
}

function snapshotFromOrder(os: Awaited<ReturnType<typeof loadSeamstressOrder>>) {
  if (!os) return '{}';
  return JSON.stringify({
    orderNumber: os.orderNumber,
    totalPieces: os.totalPieces,
    totalAmount: os.totalAmount,
    pricingModel: os.pricingModel,
    dueDate: os.dueDate,
    version: os.version,
    items: os.items.map((i) => ({
      productName: i.productName,
      quantity: i.quantityRequested,
      unitPrice: i.unitPrice,
      total: i.totalPrice,
    })),
  });
}

// -------------------------------------------------------------
// ROTA AUTENTICADA: Aceite direto pela costureira logada
// -------------------------------------------------------------
acceptanceRouter.post('/auth/:orderId/accept', authenticateToken, async (req: Request, res: Response): Promise<void> => {
  try {
    const os = await loadSeamstressOrder(req, res);
    if (!os) return;
    const user = req.user!;

    await registerAcceptance({
      req,
      os,
      acceptanceType: 'LOGIN',
      acceptedTerms: `Aceite digital realizado via painel por ${user.name} (${user.email}). ${buildTermsText(os)}`,
      snapshotData: snapshotFromOrder(os),
      changedBy: user.name,
      reason: 'Aceite digital via painel autenticado',
      userId: user.id,
    });

    res.json({ message: 'Ordem de serviço aceita com sucesso!' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao aceitar OS' });
  }
});

// -------------------------------------------------------------
// ROTA AUTENTICADA: Recusa pela costureira logada
// -------------------------------------------------------------
acceptanceRouter.post('/auth/:orderId/reject', authenticateToken, async (req: Request, res: Response): Promise<void> => {
  try {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (reason.length < 3) {
      res.status(400).json({ error: 'Por favor, informe o motivo da recusa' });
      return;
    }

    const os = await loadSeamstressOrder(req, res);
    if (!os) return;
    const user = req.user!;

    await registerRejection({
      req,
      os,
      reason,
      snapshotData: snapshotFromOrder(os),
      changedBy: user.name,
      userId: user.id,
    });

    res.json({ message: 'Recusa registrada com sucesso' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao registrar recusa' });
  }
});
