import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';

/* eslint-disable @typescript-eslint/no-explicit-any */

const BRAND = '#2C355E';
const MUTED = '#64748B';
const BORDER = '#CBD5E1';
const LIGHT = '#F1F5F9';
const TEXT = '#0F172A';

const STATUS_LABELS: Record<string, string> = {
  RASCUNHO: 'Rascunho',
  AGUARDANDO_ACEITE: 'Aguardando aceite',
  ACEITA: 'Aceita',
  RECUSADA: 'Recusada',
  EM_PRODUCAO: 'Em produção',
  PARCIALMENTE_ENTREGUE: 'Parcialmente entregue',
  CONFERENCIA: 'Em conferência',
  FINALIZADA: 'Finalizada',
  CANCELADA: 'Cancelada',
};

const money = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const date = (d?: Date | string | null) =>
  d ? new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—';
const dateTime = (d?: Date | string | null) =>
  d ? new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }) : '—';
const osNumber = (n: number) => String(n).padStart(6, '0');

let cachedLogo: Buffer | null | undefined;
function loadLogo(): Buffer | null {
  if (cachedLogo !== undefined) return cachedLogo;
  const candidates = [
    path.join(process.cwd(), 'assets', 'logo.png'),
    path.join(process.cwd(), 'server', 'assets', 'logo.png'),
  ];
  cachedLogo = null;
  for (const c of candidates) {
    try {
      cachedLogo = fs.readFileSync(c);
      break;
    } catch {
      /* tenta o próximo */
    }
  }
  return cachedLogo;
}

export interface OrderPdfOptions {
  showPrices: boolean;
  images: Map<string, Buffer>; // productId -> imagem JPG/PNG
}

/** Gera o PDF da OS no formato de documento (similar a uma nota). */
export function buildOrderPdf(os: any, opts: OrderPdfOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 40, bottom: 50, left: 40, right: 40 },
      bufferPages: true,
      info: {
        Title: `Ordem de Serviço ${osNumber(os.orderNumber)}`,
        Author: os.company.tradeName || os.company.name,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    const right = left + width;
    const bottomLimit = () => doc.page.height - doc.page.margins.bottom - 10;

    const ensureSpace = (h: number) => {
      if (doc.y + h > bottomLimit()) {
        doc.addPage();
        doc.y = doc.page.margins.top;
        return true;
      }
      return false;
    };

    const sectionTitle = (title: string) => {
      ensureSpace(40);
      doc.moveDown(0.6);
      const y = doc.y;
      doc.rect(left, y, width, 18).fill(BRAND);
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9).text(title.toUpperCase(), left + 8, y + 5, { width: width - 16 });
      doc.y = y + 24;
      doc.fillColor(TEXT);
    };

    /** Grade de campos rótulo/valor em N colunas. */
    const fieldGrid = (fields: [string, string | null | undefined][], cols = 2) => {
      const colW = width / cols;
      const rows = Math.ceil(fields.length / cols);
      for (let r = 0; r < rows; r++) {
        const rowFields = fields.slice(r * cols, r * cols + cols);
        const heights = rowFields.map(([, v]) =>
          doc.font('Helvetica').fontSize(9.5).heightOfString(v || '—', { width: colW - 12 })
        );
        const h = Math.max(...heights) + 16;
        ensureSpace(h);
        const y = doc.y;
        rowFields.forEach(([label, value], i) => {
          const x = left + i * colW;
          doc.font('Helvetica').fontSize(7).fillColor(MUTED).text(label.toUpperCase(), x + 4, y, { width: colW - 12 });
          doc.font('Helvetica').fontSize(9.5).fillColor(TEXT).text(value || '—', x + 4, y + 9, { width: colW - 12 });
        });
        doc.y = y + h;
      }
    };

    // ---------------- Cabeçalho ----------------
    const company = os.company;
    const headerTop = doc.y;
    const logo = loadLogo();
    let textX = left;
    if (logo) {
      doc.image(logo, left, headerTop, { fit: [110, 54] });
      textX = left + 120;
    }
    const boxW = 170;
    const infoW = right - boxW - 10 - textX;

    doc.font('Helvetica-Bold').fontSize(13).fillColor(BRAND).text(company.tradeName || company.name, textX, headerTop, { width: infoW });
    doc.font('Helvetica').fontSize(8).fillColor(MUTED);
    const companyLines = [
      company.tradeName && company.tradeName !== company.name ? company.name : null,
      company.cnpj ? `CNPJ: ${company.cnpj}` : null,
      [company.phone, company.email].filter(Boolean).join(' · ') || null,
      company.address,
    ].filter(Boolean) as string[];
    companyLines.forEach((l) => doc.text(l, textX, doc.y, { width: infoW }));
    const companyBottom = doc.y;

    // Caixa do número da OS
    const boxX = right - boxW;
    doc.roundedRect(boxX, headerTop, boxW, 74, 4).lineWidth(1).strokeColor(BRAND).stroke();
    doc.rect(boxX, headerTop, boxW, 18).fill(BRAND);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8.5).text('ORDEM DE SERVIÇO', boxX, headerTop + 5, { width: boxW, align: 'center' });
    doc.fillColor(TEXT).font('Helvetica-Bold').fontSize(18).text(`Nº ${osNumber(os.orderNumber)}`, boxX, headerTop + 24, { width: boxW, align: 'center' });
    doc.font('Helvetica').fontSize(7.5).fillColor(MUTED)
      .text(`Emissão: ${date(os.createdAt)}   ·   Versão ${os.version}`, boxX, headerTop + 47, { width: boxW, align: 'center' })
      .text(`Situação: ${STATUS_LABELS[os.status] || os.status}`, boxX, headerTop + 58, { width: boxW, align: 'center' });

    doc.y = Math.max(companyBottom, headerTop + 74) + 10;
    doc.moveTo(left, doc.y).lineTo(right, doc.y).lineWidth(0.8).strokeColor(BORDER).stroke();
    doc.y += 4;

    // ---------------- Prestador ----------------
    const tp = os.thirdParty;
    sectionTitle('Prestador de serviço');
    const address = [tp.address, [tp.city, tp.state].filter(Boolean).join('/')].filter(Boolean).join(' — ');
    const tpFields: [string, string | null | undefined][] = [
      ['Nome / Razão social', tp.name],
      ['CPF / CNPJ', tp.cpfCnpj],
      ['WhatsApp', tp.whatsapp],
      ['Telefone', tp.phone],
      ['E-mail', tp.email],
      ['Endereço', address || null],
    ];
    if (opts.showPrices) {
      tpFields.push(['Chave PIX', tp.pixKey ? `${tp.pixKey}${tp.pixType ? ` (${tp.pixType})` : ''}` : null]);
      tpFields.push(['Dados bancários', tp.bankInfo]);
    }
    fieldGrid(tpFields, 2);

    // ---------------- Dados da OS ----------------
    sectionTitle('Dados da ordem de serviço');
    fieldGrid(
      [
        ['Data de emissão', date(os.createdAt)],
        ['Prazo de entrega', date(os.dueDate)],
        ['Total de peças', String(os.totalPieces)],
        ['Precificação', os.pricingModel === 'FIXED_PRICE' ? 'Preço fechado' : 'Preço por peça'],
        ['Emitida por', os.createdByUser?.name],
        [
          'Aceite',
          !os.requiresAcceptance
            ? 'Dispensado (liberada direto para produção)'
            : os.acceptedAt
              ? `Aceita em ${dateTime(os.acceptedAt)}${os.acceptanceType === 'LOGIN' ? ' (com login)' : os.acceptanceType === 'PUBLIC_LINK' ? ' (link digital)' : ''}`
              : 'Pendente',
        ],
      ],
      3
    );

    // ---------------- Itens ----------------
    sectionTitle('Itens / serviços');

    const hasImages = os.items.some((it: any) => it.productId && opts.images.has(it.productId));
    const imgW = hasImages ? 40 : 0;
    type Col = { key: string; label: string; w: number; align: 'left' | 'right' | 'center' };
    const cols: Col[] = [
      { key: 'n', label: '#', w: 20, align: 'center' },
      ...(hasImages ? [{ key: 'img', label: '', w: imgW, align: 'center' as const }] : []),
      { key: 'product', label: 'Produto / descrição', w: 0, align: 'left' },
      { key: 'sku', label: 'SKU', w: 70, align: 'left' },
      { key: 'qty', label: 'Qtd.', w: 40, align: 'right' },
      { key: 'delivered', label: 'Entreg.', w: 50, align: 'right' },
      ...(opts.showPrices
        ? [
            { key: 'unit', label: 'Valor unit.', w: 62, align: 'right' as const },
            { key: 'total', label: 'Total', w: 70, align: 'right' as const },
          ]
        : []),
    ];
    const fixedW = cols.reduce((s, c) => s + c.w, 0);
    cols.find((c) => c.key === 'product')!.w = width - fixedW;

    const drawHeader = () => {
      const y = doc.y;
      doc.rect(left, y, width, 16).fill(LIGHT);
      let x = left;
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(MUTED);
      for (const c of cols) {
        doc.text(c.label.toUpperCase(), x + 4, y + 5, { width: c.w - 8, align: c.align });
        x += c.w;
      }
      doc.y = y + 18;
    };
    drawHeader();

    os.items.forEach((it: any, idx: number) => {
      const productText = it.productName;
      const descText = it.description || '';
      const productW = cols.find((c) => c.key === 'product')!.w - 8;
      doc.font('Helvetica-Bold').fontSize(9);
      let h = doc.heightOfString(productText, { width: productW });
      if (descText) {
        doc.font('Helvetica').fontSize(7.5);
        h += doc.heightOfString(descText, { width: productW }) + 2;
      }
      const rowH = Math.max(h + 10, hasImages ? 44 : 20);

      if (ensureSpace(rowH)) drawHeader();
      const y = doc.y;
      if (idx % 2 === 1) doc.rect(left, y - 1, width, rowH).fill('#FAFBFC');

      let x = left;
      for (const c of cols) {
        const opt = { width: c.w - 8, align: c.align };
        doc.fillColor(TEXT);
        switch (c.key) {
          case 'n':
            doc.font('Helvetica').fontSize(8.5).text(String(idx + 1), x + 4, y + 5, opt);
            break;
          case 'img': {
            const img = it.productId ? opts.images.get(it.productId) : undefined;
            if (img) {
              try {
                doc.image(img, x + 3, y + 3, { fit: [c.w - 6, rowH - 6], align: 'center', valign: 'center' });
              } catch {
                /* imagem inválida: ignora */
              }
            }
            break;
          }
          case 'product':
            doc.font('Helvetica-Bold').fontSize(9).text(productText, x + 4, y + 5, opt);
            if (descText) doc.font('Helvetica').fontSize(7.5).fillColor(MUTED).text(descText, x + 4, doc.y + 1, opt);
            break;
          case 'sku':
            doc.font('Helvetica').fontSize(7.5).fillColor(MUTED).text(it.product?.sku || '—', x + 4, y + 6, opt);
            break;
          case 'qty':
            doc.font('Helvetica-Bold').fontSize(9).text(String(it.quantityRequested), x + 4, y + 5, opt);
            break;
          case 'delivered':
            doc.font('Helvetica').fontSize(9).text(String(it.quantityDelivered), x + 4, y + 5, opt);
            break;
          case 'unit':
            doc.font('Helvetica').fontSize(8.5).text(money(it.unitPrice), x + 4, y + 5, opt);
            break;
          case 'total':
            doc.font('Helvetica-Bold').fontSize(8.5).text(money(it.totalPrice), x + 4, y + 5, opt);
            break;
        }
        x += c.w;
      }
      doc.y = y + rowH;
      doc.moveTo(left, doc.y).lineTo(right, doc.y).lineWidth(0.5).strokeColor(BORDER).stroke();
    });

    // ---------------- Totais ----------------
    const payment = (os.payments || []).find((p: any) => p.status !== 'CANCELADO');
    const totals: [string, string, boolean?][] = [['Total de peças', String(os.totalPieces)]];
    if (opts.showPrices) {
      const itemsSum = os.items.reduce((s: number, it: any) => s + it.totalPrice, 0);
      if (os.pricingModel === 'FIXED_PRICE') totals.push(['Soma dos itens', money(itemsSum)]);
      totals.push([os.pricingModel === 'FIXED_PRICE' ? 'Valor fechado da OS' : 'Valor total da OS', money(os.totalAmount), true]);
      if (payment && payment.paidAmount > 0) {
        totals.push(['Valor já pago', money(payment.paidAmount)]);
        totals.push(['Saldo a pagar', money(payment.remainingAmount), true]);
      }
    }
    const totW = 230;
    ensureSpace(totals.length * 16 + 12);
    doc.y += 6;
    for (const [label, value, strong] of totals) {
      const y = doc.y;
      if (strong) doc.rect(right - totW, y - 2, totW, 16).fill(LIGHT);
      doc.font(strong ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor(strong ? BRAND : TEXT);
      doc.text(label, right - totW + 8, y + 2, { width: totW / 2, align: 'left' });
      doc.text(value, right - totW / 2, y + 2, { width: totW / 2 - 8, align: 'right' });
      doc.y = y + 16;
    }

    // ---------------- Observações ----------------
    if (os.notes) {
      sectionTitle('Observações');
      doc.font('Helvetica').fontSize(9).fillColor(TEXT).text(os.notes, left + 4, doc.y, { width: width - 8 });
    }

    // ---------------- Assinaturas ----------------
    ensureSpace(90);
    doc.y = Math.max(doc.y + 40, doc.y);
    const sigY = Math.min(doc.y + 20, bottomLimit() - 30);
    const sigW = (width - 40) / 2;
    [
      [left, company.tradeName || company.name],
      [left + sigW + 40, tp.name],
    ].forEach(([x, name]) => {
      doc.moveTo(x as number, sigY).lineTo((x as number) + sigW, sigY).lineWidth(0.8).strokeColor(TEXT).stroke();
      doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(name as string, x as number, sigY + 4, { width: sigW, align: 'center' });
    });
    doc.font('Helvetica').fontSize(7).fillColor(MUTED)
      .text('Contratante', left, sigY + 14, { width: sigW, align: 'center' })
      .text('Prestador de serviço', left + sigW + 40, sigY + 14, { width: sigW, align: 'center' });

    // ---------------- Rodapé ----------------
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      // Zera a margem inferior para escrever no rodapé sem criar nova página
      doc.page.margins.bottom = 0;
      const fy = doc.page.height - 32;
      doc.font('Helvetica').fontSize(7).fillColor(MUTED);
      doc.text(
        `OS Nº ${osNumber(os.orderNumber)} · Gerado em ${dateTime(new Date())}${opts.showPrices ? '' : ' · Documento sem valores'}`,
        left, fy, { width: width / 2, lineBreak: false }
      );
      doc.text(`Página ${i - range.start + 1} de ${range.count}`, left + width / 2, fy, { width: width / 2, align: 'right', lineBreak: false });
    }

    doc.end();
  });
}
