import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt) as (pw: crypto.BinaryLike, salt: crypto.BinaryLike, len: number, opts: crypto.ScryptOptions) => Promise<Buffer>;

// Parâmetros fortes (N=2^15, r=8, p=1 ≈ 32 MB por hash)
const N = 32768, R = 8, P = 1, LEN = 64;

/** Formato: scrypt$N$r$p$salt$hash (base64url) */
export const hashPassword = async (password: string) => {
    const salt = crypto.randomBytes(16);
    const hash = await scrypt(password.normalize('NFKC'), salt, LEN, { N, r: R, p: P, maxmem: 128 * N * R * 2 });
    return `scrypt$${N}$${R}$${P}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
};

export const verifyPassword = async (password: string, stored: string) => {
    const [alg, n, r, p, saltB64, hashB64] = stored.split('$');
    if (alg !== 'scrypt' || !saltB64 || !hashB64) return false;
    const expected = Buffer.from(hashB64, 'base64url');
    const got = await scrypt(password.normalize('NFKC'), Buffer.from(saltB64, 'base64url'), expected.length, { N: Number(n), r: Number(r), p: Number(p), maxmem: 128 * Number(n) * Number(r) * 2 });
    return crypto.timingSafeEqual(got, expected);
};

/** Regra mínima de senha: 10+ caracteres, com letras e números. */
export const passwordProblem = (pw: string): string | null => {
    if (pw.length < 10) return 'A senha precisa ter pelo menos 10 caracteres';
    if (!/[a-zA-Z]/.test(pw) || !/\d/.test(pw)) return 'A senha precisa ter letras e números';
    if (pw.length > 200) return 'Senha longa demais';
    return null;
};

/** Hash fixo usado quando o e-mail não existe, para o tempo de resposta não revelar contas. */
export const DUMMY_HASH = 'scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA$' + Buffer.alloc(64).toString('base64url');
