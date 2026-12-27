import { useState } from 'react';
import { getRiderAvatarAccent, getRiderInitials } from '../lib/riderUtils';
import type { Rider } from '../types/domain';

interface RiderAvatarProps {
  readonly rider: Rider;
  readonly size?: 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES = {
  sm: 'h-8 w-8 text-[11px]',
  md: 'h-10 w-10 text-xs',
  lg: 'h-16 w-16 text-lg',
} as const;

export function RiderAvatar({ rider, size = 'md' }: RiderAvatarProps) {
  const [imgError, setImgError] = useState(false);

  if (rider.photoUrl && !imgError) {
    return (
      <img
        src={rider.photoUrl}
        alt={rider.fullName}
        onError={() => setImgError(true)}
        className={`${SIZE_CLASSES[size]} shrink-0 rounded-full object-cover ring-1 ring-black/10`}
      />
    );
  }

  return (
    <div
      className={`${SIZE_CLASSES[size]} shrink-0 rounded-full bg-gradient-to-br ${getRiderAvatarAccent(rider)} text-white font-semibold tracking-tight flex items-center justify-center ring-1 ring-black/10 select-none`}
      aria-label={rider.fullName}
    >
      {getRiderInitials(rider.fullName)}
    </div>
  );
}
