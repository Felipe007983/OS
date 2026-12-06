import { useEffect } from 'react';

/** Título da aba por página. */
export const useTitle = (title?: string) => {
    useEffect(() => {
        document.title = title ? `${title} · Alliança Safety` : 'Alliança Safety · EPI agrícola e uniformes profissionais';
    }, [title]);
};
