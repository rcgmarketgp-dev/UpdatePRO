import React, { useEffect, useState } from 'react';
import { Cog } from 'lucide-react';
import { getAccessToken } from '../../services/googleAuth';
import { fetchDriveImageDataUrl } from '../../services/driveService';

interface DriveImageProps {
  src?: string;
  thumbnailUrl?: string;
  driveFileId?: string;
  alt: string;
  className?: string;
}

export const DriveImage: React.FC<DriveImageProps> = ({
  src,
  thumbnailUrl,
  driveFileId,
  alt,
  className = 'w-full h-full object-cover',
}) => {
  const cleanThumb = thumbnailUrl?.trim() || undefined;
  const cleanSrc = src?.trim() || undefined;
  const [resolvedSrc, setResolvedSrc] = useState<string | undefined>(cleanThumb || cleanSrc);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    setResolvedSrc(cleanThumb || cleanSrc);

    if (driveFileId) {
      const token = getAccessToken();
      if (token) {
        fetchDriveImageDataUrl(token, driveFileId).then((cachedUrl) => {
          const trimmedCached = cachedUrl?.trim();
          if (active && trimmedCached) {
            setResolvedSrc(trimmedCached);
          }
        });
      }
    }
    return () => {
      active = false;
    };
  }, [cleanSrc, cleanThumb, driveFileId]);

  const finalSrc = resolvedSrc?.trim() || undefined;

  if (!finalSrc || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#0B1F4B]/10 via-slate-100 to-[#1E6BFF]/10 dark:from-[#0B1F4B]/40 dark:via-slate-900 dark:to-[#1E6BFF]/20 text-slate-400 dark:text-slate-500 ${className}`}
        aria-label={alt}
      >
        <Cog className="w-10 h-10 opacity-50 mb-1.5" />
        <span className="text-[11px] font-medium px-2 text-center truncate max-w-full">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={finalSrc}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => {
        if (cleanSrc && finalSrc !== cleanSrc) {
          setResolvedSrc(cleanSrc);
        } else {
          setFailed(true);
        }
      }}
      className={className}
    />
  );
};
