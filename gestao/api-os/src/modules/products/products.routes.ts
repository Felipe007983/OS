import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { authenticateToken, requireAdmin } from '../../middlewares/auth.middleware.js';
import { logAudit } from '../../middlewares/audit.service.js';
import { getParam } from '../../shared/params.js';
import { nullableText, firstZodError } from '../../shared/zod.js';
import { generateSku } from '../../shared/sku.js';

export const productsRouter = Router();

productsRouter.use(authenticateToken);

/** Limite de 4 MB por arquivo (compatível com o limite de corpo da Vercel). */
export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;
const ALLOWED_MIME: Record<string, 'IMAGE' | 'PDF'> = {
  'image/jpeg': 'IMAGE',
  'image/png': 'IMAGE',
  'image/webp': 'IMAGE',
  'application/pdf': 'PDF',
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1 },
});

/** Metadados dos anexos (nunca retorna o conteúdo binário em listagens). */
export const attachmentMetaSelect = {
  id: true,
  kind: true,
  fileName: true,
  mimeType: true,
  size: true,
  createdAt: true,
} as const;

const productSchema = z.object({
  name: z.string().trim().min(2, 'Nome é obrigatório'),
  sku: nullableText(),
  category: nullableText(),
  description: nullableText(),
  defaultUnitPrice: z.coerce.number().min(0, 'Valor unitário não pode ser negativo'),
  active: z.boolean().optional(),
});

async function skuTaken(companyId: string, sku: string, ignoreId?: string) {
  const found = await prisma.product.findFirst({
    where: { companyId, sku: { equals: sku, mode: 'insensitive' }, ...(ignoreId ? { id: { not: ignoreId } } : {}) },
    select: { id: true },
  });
  return Boolean(found);
}

productsRouter.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const products = await prisma.product.findMany({
      where: { companyId: req.user!.companyId },
      include: { attachments: { select: attachmentMetaSelect, orderBy: { createdAt: 'asc' } } },
      orderBy: { name: 'asc' },
    });
    res.json(products);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao listar produtos' });
  }
});

// Sugestão de SKU para o formulário
productsRouter.get('/next-sku', requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const name = String(req.query.name || '');
    const category = String(req.query.category || '');
    res.json({ sku: await generateSku(req.user!.companyId, name, category) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao gerar SKU' });
  }
});

productsRouter.post('/', requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const parseResult = productSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: firstZodError(parseResult.error) });
      return;
    }

    const data = parseResult.data;
    const companyId = req.user!.companyId;

    let sku = data.sku?.toUpperCase() || null;
    if (sku && (await skuTaken(companyId, sku))) {
      res.status(400).json({ error: `Já existe um produto com o SKU ${sku}` });
      return;
    }
    if (!sku) sku = await generateSku(companyId, data.name, data.category);

    const product = await prisma.product.create({
      data: {
        companyId,
        name: data.name,
        sku,
        category: data.category,
        description: data.description,
        defaultUnitPrice: data.defaultUnitPrice,
        active: data.active ?? true,
      },
      include: { attachments: { select: attachmentMetaSelect } },
    });

    await logAudit({ req, action: 'CREATE', entity: 'Product', entityId: product.id, newValues: { name: product.name, sku } });

    res.status(201).json(product);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao criar produto' });
  }
});

productsRouter.put('/:id', requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req, 'id');
    const companyId = req.user!.companyId;
    const parseResult = productSchema.partial().safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: firstZodError(parseResult.error) });
      return;
    }

    const existing = await prisma.product.findFirst({ where: { id, companyId } });
    if (!existing) {
      res.status(404).json({ error: 'Produto não encontrado' });
      return;
    }

    const data = { ...parseResult.data };
    if (data.sku !== undefined) {
      if (data.sku) {
        data.sku = data.sku.toUpperCase();
        if (await skuTaken(companyId, data.sku, id)) {
          res.status(400).json({ error: `Já existe um produto com o SKU ${data.sku}` });
          return;
        }
      } else {
        // SKU apagado: gera um novo automaticamente
        data.sku = await generateSku(companyId, data.name ?? existing.name, data.category ?? existing.category);
      }
    }

    await prisma.product.update({ where: { id }, data });
    res.json({ message: 'Produto atualizado com sucesso' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao atualizar produto' });
  }
});

// ------------------------- ANEXOS -------------------------

function handleUpload(req: Request, res: Response, next: NextFunction) {
  upload.single('file')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      res.status(400).json({
        error: err.code === 'LIMIT_FILE_SIZE' ? 'Arquivo muito grande (máximo 4 MB)' : 'Falha no envio do arquivo',
      });
      return;
    }
    if (err) {
      next(err);
      return;
    }
    next();
  });
}

productsRouter.post('/:id/attachments', requireAdmin, handleUpload, async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req, 'id');
    const product = await prisma.product.findFirst({ where: { id, companyId: req.user!.companyId } });
    if (!product) {
      res.status(404).json({ error: 'Produto não encontrado' });
      return;
    }

    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Selecione um arquivo' });
      return;
    }

    const kind = ALLOWED_MIME[file.mimetype];
    if (!kind) {
      res.status(400).json({ error: 'Formato não suportado. Envie uma imagem (JPG, PNG, WEBP) ou PDF.' });
      return;
    }

    // Mantém apenas uma imagem principal por produto: a nova substitui a anterior
    if (kind === 'IMAGE') {
      await prisma.productAttachment.deleteMany({ where: { productId: id, kind: 'IMAGE' } });
    }

    const fileName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const attachment = await prisma.productAttachment.create({
      data: {
        productId: id,
        kind,
        fileName,
        mimeType: file.mimetype,
        size: file.size,
        data: new Uint8Array(file.buffer),
      },
      select: attachmentMetaSelect,
    });

    await logAudit({ req, action: 'UPLOAD', entity: 'Product', entityId: id, newValues: { fileName, kind, size: file.size } });

    res.status(201).json(attachment);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao salvar anexo' });
  }
});

productsRouter.get('/:id/attachments/:attachmentId', async (req: Request, res: Response): Promise<void> => {
  try {
    const attachment = await prisma.productAttachment.findFirst({
      where: {
        id: getParam(req, 'attachmentId'),
        productId: getParam(req, 'id'),
        product: { companyId: req.user!.companyId },
      },
    });
    if (!attachment) {
      res.status(404).json({ error: 'Anexo não encontrado' });
      return;
    }

    res.setHeader('Content-Type', attachment.mimeType);
    res.setHeader('Content-Length', String(attachment.size));
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader(
      'Content-Disposition',
      `${req.query.download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(attachment.fileName)}`
    );
    res.end(Buffer.from(attachment.data));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao carregar anexo' });
  }
});

productsRouter.delete('/:id/attachments/:attachmentId', requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const deleted = await prisma.productAttachment.deleteMany({
      where: {
        id: getParam(req, 'attachmentId'),
        productId: getParam(req, 'id'),
        product: { companyId: req.user!.companyId },
      },
    });
    if (deleted.count === 0) {
      res.status(404).json({ error: 'Anexo não encontrado' });
      return;
    }
    res.json({ message: 'Anexo removido' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao remover anexo' });
  }
});
