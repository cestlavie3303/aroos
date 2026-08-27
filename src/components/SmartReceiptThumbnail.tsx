import React, { useState, useEffect } from 'react';
import { WalletType } from '../types';

interface SmartReceiptThumbnailProps {
  photoUrl: string;
  orderNum?: string;
  paymentSeq?: number;
  wallet?: WalletType;
  amount?: number;
  senderInfo?: string;
  alt?: string;
  className?: string;
  containerClassName?: string;
}

export const SmartReceiptThumbnail: React.FC<SmartReceiptThumbnailProps> = ({
  photoUrl,
  orderNum,
  paymentSeq,
  wallet,
  amount,
  senderInfo,
  alt = 'إيصال الدفع',
  className = '',
  containerClassName = '',
}) => {
  const [aspectRatio, setAspectRatio] = useState<number | null>(null);
  const [isLoaded, setIsLoaded] = useState<boolean>(false);
  const [hasError, setHasError] = useState<boolean>(false);

  // Compute smart focus position dynamically based on aspect ratio & wallet type
  const getSmartStyle = () => {
    if (!aspectRatio) {
      // Default initial safe focus on typical top-middle amount area
      return {
        objectFit: 'cover' as const,
        objectPosition: 'center 30%',
      };
    }

    // Wide / Landscape cropped image (width > height)
    if (aspectRatio < 0.95) {
      return {
        objectFit: 'contain' as const,
        objectPosition: 'center center',
      };
    }

    // Square or nearly square image (1:1 up to 1:1.25)
    if (aspectRatio >= 0.95 && aspectRatio < 1.3) {
      return {
        objectFit: 'cover' as const,
        objectPosition: 'center 38%',
      };
    }

    // Standard portrait photo (1.3 to 1.65)
    if (aspectRatio >= 1.3 && aspectRatio < 1.65) {
      const isInstaPay = wallet && wallet.includes('انستا باي');
      return {
        objectFit: 'cover' as const,
        objectPosition: isInstaPay ? 'center 32%' : 'center 36%',
      };
    }

    // Tall Smartphone screenshot (Aspect ratio >= 1.65, e.g., 9:16 or 9:20 full screen)
    // In full phone screenshots, status bar + header take top ~15-20%, amount + sender/recipient are at 26%-45%
    const isInstaPay = wallet && wallet.includes('انستا باي');
    const isWallet = wallet && wallet.includes('محفظة');
    
    let focalY = '30%';
    if (isInstaPay) focalY = '29%';
    else if (isWallet) focalY = '34%';

    return {
      objectFit: 'cover' as const,
      objectPosition: `center ${focalY}`,
    };
  };

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement, Event>) => {
    const img = e.currentTarget;
    if (img.naturalWidth && img.naturalHeight) {
      setAspectRatio(img.naturalHeight / img.naturalWidth);
    }
    setIsLoaded(true);
  };

  const smartStyle = getSmartStyle();

  return (
    <div
      className={`relative w-full h-full bg-stone-950 overflow-hidden flex items-center justify-center select-none ${containerClassName}`}
    >
      {/* Background ambient glow if landscape */}
      {aspectRatio !== null && aspectRatio < 0.95 && isLoaded && (
        <img
          src={photoUrl}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover blur-md opacity-25 scale-125 pointer-events-none"
        />
      )}

      {/* Main Smart Focused Receipt Image */}
      {!hasError ? (
        <img
          src={photoUrl}
          alt={alt}
          loading="lazy"
          onLoad={handleImageLoad}
          onError={() => setHasError(true)}
          style={smartStyle}
          className={`w-full h-full transition-transform duration-300 group-hover:scale-105 ${
            isLoaded ? 'opacity-100' : 'opacity-0'
          } ${className}`}
        />
      ) : (
        <div className="flex flex-col items-center justify-center p-2 text-stone-500 text-[9px] text-center">
          <span>تعذر تحميل الصورة</span>
        </div>
      )}

      {/* Sequence tag if provided */}
      {paymentSeq !== undefined && (
        <div className="absolute top-0.5 right-0.5 bg-stone-950/85 text-amber-300 text-[7px] font-black px-1 py-0.2 rounded backdrop-blur-xs border border-stone-800 pointer-events-none">
          #{paymentSeq}
        </div>
      )}
    </div>
  );
};
