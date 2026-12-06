import { cn } from '../lib/utils';
import { BRAND_NAME } from '../lib/brand';

interface LogoProps {
  className?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
}

const sizes = {
  xs: 'h-8',
  sm: 'h-10',
  md: 'h-14',
  lg: 'h-20',
  xl: 'h-28',
};

export function Logo({ className, size = 'md' }: LogoProps) {
  return (
    <img
      src="/logo-mark.png"
      alt={BRAND_NAME}
      className={cn('w-auto object-contain', sizes[size], className)}
    />
  );
}
