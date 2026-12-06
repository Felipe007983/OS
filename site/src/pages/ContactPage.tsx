import { useState, type FormEvent } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { useSite } from '../context/SiteContext';
import { PageIntro } from '../components/PageIntro';
import { WhatsIcon } from '../components/Brand';
import { telHref } from '../lib/format';
import { useTitle } from '../lib/useTitle';

/** Contato: o formulário monta a mensagem e abre o WhatsApp do comercial, pronta para enviar. */
export const ContactPage = () => {
    useTitle('Contato');
    const { settings, waLink, categories } = useSite();
    const [f, setF] = useState({ nome: '', empresa: '', categoria: '', qtd: '', msg: '' });
    const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(s => ({ ...s, [k]: e.target.value }));

    const submit = (e: FormEvent) => {
        e.preventDefault();
        const lines = [
            `Olá! Meu nome é ${f.nome}${f.empresa ? `, da empresa ${f.empresa}` : ''}.`,
            f.categoria && `Tenho interesse em: ${f.categoria}.`,
            f.qtd && `Quantidade aproximada: ${f.qtd}.`,
            f.msg,
        ].filter(Boolean);
        window.open(waLink(lines.join('\n')), '_blank', 'noreferrer');
    };

    return (
        <>
            <PageIntro crumbs={[{ label: 'Contato' }]} title="Fale com o comercial">
                <p className="lead">Preencha os dados e a mensagem abre no WhatsApp, pronta para enviar. Se preferir, ligue.</p>
            </PageIntro>

            <section className="section contact-page">
                <div className="wrap contact-grid">
                    <div className="contact-details">
                        <dl>
                            {settings.contactName && <div><dt className="mono">Atendimento comercial</dt><dd>{settings.contactName}</dd></div>}
                            {settings.phoneDisplay && settings.whatsapp && <div><dt className="mono">Telefone e WhatsApp</dt><dd><a href={telHref(settings.whatsapp)}>{settings.phoneDisplay}</a></dd></div>}
                            {settings.city && <div><dt className="mono">Cidade</dt><dd>{settings.city}</dd></div>}
                            {settings.instagram && <div><dt className="mono">Instagram</dt><dd><a href={settings.instagram} target="_blank" rel="noreferrer">Ver perfil <ArrowUpRight size={16} /></a></dd></div>}
                        </dl>
                        {settings.whatsapp && <a href={waLink()} target="_blank" rel="noreferrer" className="btn btn-line btn-block"><WhatsIcon /> Abrir conversa no WhatsApp</a>}
                    </div>

                    <form className="form-panel" onSubmit={submit} aria-labelledby="form-titulo">
                        <h2 id="form-titulo" className="h-lg">Pedido de orçamento</h2>
                        <div className="field-row">
                            <div className="field"><label htmlFor="c-nome">Nome <span aria-hidden="true">*</span></label><input id="c-nome" required value={f.nome} onChange={set('nome')} autoComplete="name" /></div>
                            <div className="field"><label htmlFor="c-emp">Empresa ou fazenda</label><input id="c-emp" value={f.empresa} onChange={set('empresa')} autoComplete="organization" /></div>
                        </div>
                        <div className="field-row">
                            <div className="field">
                                <label htmlFor="c-cat">Linha de produto</label>
                                <select id="c-cat" value={f.categoria} onChange={set('categoria')}>
                                    <option value="">Vários itens</option>
                                    {categories.map(c => <option key={c.key} value={c.label}>{c.label}</option>)}
                                </select>
                            </div>
                            <div className="field"><label htmlFor="c-qtd">Quantidade</label><input id="c-qtd" value={f.qtd} onChange={set('qtd')} placeholder="Ex.: 50 unidades" /></div>
                        </div>
                        <div className="field"><label htmlFor="c-msg">Mensagem</label><textarea id="c-msg" rows={5} value={f.msg} onChange={set('msg')} placeholder="Itens, tamanhos, cores e prazo" /></div>
                        {settings.whatsapp ? (
                            <button type="submit" className="btn btn-primary btn-block"><WhatsIcon /> Enviar pelo WhatsApp</button>
                        ) : (
                            <p className="muted">O WhatsApp do comercial ainda não foi configurado.</p>
                        )}
                    </form>
                </div>
            </section>
        </>
    );
};
