/**
 * O módulo de estoque tem CSS próprio (src/modules/estoque/estoque.css).
 * Este plugin prefixa cada seletor desse arquivo com ".mod-estoque", para que ele só
 * valha dentro do módulo e não colida com as classes do Tailwind usadas no resto do app.
 */
const SCOPE = '.mod-estoque';
const scopeEstoque = () => ({
  postcssPlugin: 'scope-estoque',
  Once(root) {
    const file = (root.source && root.source.input && root.source.input.file) || '';
    if (!/modules[\/]estoque[\/].*\.css$/.test(file)) return;
    root.walkRules((rule) => {
      if (rule.parent && rule.parent.type === 'atrule' && /keyframes$/i.test(rule.parent.name)) return;
      rule.selectors = rule.selectors.map((sel) => {
        const s = sel.trim();
        if (s.startsWith(SCOPE)) return s;
        if (/^(:root|html|body)\b/.test(s)) return s.replace(/^(:root|html|body)/, SCOPE);
        return `${SCOPE} ${s}`;
      });
    });
  },
});
scopeEstoque.postcss = true;

export default {
  plugins: [scopeEstoque(), (await import('tailwindcss')).default, (await import('autoprefixer')).default],
};
