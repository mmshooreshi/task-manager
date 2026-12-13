import React, { useEffect, useState } from 'react';
import { hasImageFailed, isImageWarmed, markImageFailed, markImageWarmed } from '../lib/imageCache';

interface CachedImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src: string;
  /** Hide the <img> element smoothly when remote host fails to serve the image. */
  hideOnError?: boolean;
  /** Fallback node rendered if hideOnError is false and image errors out. */
  fallback?: React.ReactNode;
}

/** Cached external/local image wrapper with no-referrer loading and 0ms warmed memory/CacheStorage hits. */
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
  const [failed, setFailed] = useState(() => hasImageFailed(src));
  const [loaded, setLoaded] = useState(() => isImageWarmed(src) || src.startsWith('data:'));

  useEffect(() => {
    setFailed(hasImageFailed(src));
    setLoaded(isImageWarmed(src) || src.startsWith('data:'));
  }, [src]);

  if (failed) {
    return hideOnError ? null : <>{fallback}</>;
  }

  return (
    <img
      src={src}
      referrerPolicy="no-referrer"
      decoding="async"
      loading={loaded ? 'eager' : loading}
      onLoad={(e) => {
        markImageWarmed(src);
        setLoaded(true);
        onLoad?.(e);
      }}
      onError={(e) => {
        markImageFailed(src);
        setFailed(true);
        onError?.(e);
      }}
      className={`${className} ${loaded ? 'opacity-100' : 'opacity-90'} transition-opacity duration-150`}
      {...rest}
    />
  );
};
