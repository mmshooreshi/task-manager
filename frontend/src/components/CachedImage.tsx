import React, { useEffect, useState } from 'react';
import { hasImageFailed, isImageWarmed, markImageFailed, markImageWarmed } from '../lib/imageCache';
import { useMediaToken } from '../lib/media';
import { API_ORIGIN } from '../services/api';

interface CachedImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src: string;
  /** Hide the <img> element smoothly when remote host fails to serve the image. */
  hideOnError?: boolean;
  /** Fallback node rendered if hideOnError is false and image errors out. */
  fallback?: React.ReactNode;
}

/** Cached external/local image wrapper with no-referrer loading, media-token auth for /api/hub/logs photos, and 0ms warmed hits. */
export const CachedImage: React.FC<CachedImageProps> = ({
  src,
  hideOnError = false,
  fallback = null,
  className = '',
  loading = 'lazy',
  onLoad,
  onError,
  ...rest
}) => {
  const isLogPhotoPath = src.startsWith('/api/hub/logs/');
  const mediaToken = useMediaToken();
  const actualSrc = isLogPhotoPath
    ? (mediaToken ? `${API_ORIGIN}${src}${src.includes('?') ? '&' : '?'}token=${encodeURIComponent(mediaToken)}` : '')
    : src;

  const [failed, setFailed] = useState(() => Boolean(actualSrc && hasImageFailed(actualSrc)));
  const [loaded, setLoaded] = useState(() => Boolean(actualSrc && (isImageWarmed(actualSrc) || actualSrc.startsWith('data:'))));

  useEffect(() => {
    setFailed(Boolean(actualSrc && hasImageFailed(actualSrc)));
    setLoaded(Boolean(actualSrc && (isImageWarmed(actualSrc) || actualSrc.startsWith('data:'))));
  }, [actualSrc]);

  if (!actualSrc) {
    return hideOnError ? null : <>{fallback}</>;
  }

  if (failed) {
    return hideOnError ? null : <>{fallback}</>;
  }

  return (
    <img
      src={actualSrc}
      referrerPolicy="no-referrer"
      decoding="async"
      loading={loaded ? 'eager' : loading}
      onLoad={(e) => {
        markImageWarmed(actualSrc);
        setLoaded(true);
        onLoad?.(e);
      }}
      onError={(e) => {
        markImageFailed(actualSrc);
        setFailed(true);
        onError?.(e);
      }}
      className={`${className} ${loaded ? 'opacity-100' : 'opacity-90'} transition-opacity duration-150`}
      {...rest}
    />
  );
};
