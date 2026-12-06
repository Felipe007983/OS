import { Lock } from 'lucide-react';

export function NoAccess({ text = 'Seu perfil não tem permissão para esta área. Fale com o administrador.' }: { text?: string }) {
  return (
    <div className="mx-auto mt-16 flex max-w-md flex-col items-center gap-3 px-6 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500">
        <Lock className="h-5 w-5" />
      </span>
      <p className="text-base font-semibold text-slate-900">Sem acesso</p>
      <p className="text-sm text-slate-500">{text}</p>
    </div>
  );
}
