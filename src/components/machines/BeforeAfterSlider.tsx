import React, { useState } from 'react';
import { MoveHorizontal } from 'lucide-react';
import { DriveImage } from '../common/DriveImage';
import { MachinePhoto } from '../../types';

interface BeforeAfterSliderProps {
  beforePhoto: MachinePhoto;
  afterPhoto: MachinePhoto;
}

export const BeforeAfterSlider: React.FC<BeforeAfterSliderProps> = ({
  beforePhoto,
  afterPhoto,
}) => {
  const [position, setPosition] = useState(50);

  return (
    <div className="space-y-3">
      <div className="relative w-full aspect-[16/10] max-h-[460px] rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 select-none bg-slate-900">
        {/* After image (bottom layer) */}
        <DriveImage
          src={afterPhoto.url}
          thumbnailUrl={afterPhoto.thumbnailUrl}
          driveFileId={afterPhoto.driveFileId}
          alt="بعد از اورهال"
          className="w-full h-full object-cover"
        />

        {/* Before image (clipped top layer) */}
        <div
          className="absolute inset-0 overflow-hidden"
          style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
        >
          <DriveImage
            src={beforePhoto.url}
            thumbnailUrl={beforePhoto.thumbnailUrl}
            driveFileId={beforePhoto.driveFileId}
            alt="قبل از اورهال"
            className="w-full h-full object-cover"
          />
        </div>

        {/* Labels */}
        <span className="absolute top-3 right-3 bg-slate-900/75 text-white text-xs font-semibold px-2.5 py-1 rounded-lg pointer-events-none">
          قبل از اورهال
        </span>
        <span className="absolute top-3 left-3 bg-[#1E6BFF]/90 text-white text-xs font-semibold px-2.5 py-1 rounded-lg pointer-events-none">
          بعد از اورهال
        </span>

        {/* Divider handle */}
        <div
          className="absolute inset-y-0 w-0.5 bg-white shadow-lg pointer-events-none"
          style={{ left: `${position}%` }}
        >
          <div className="w-9 h-9 rounded-full bg-white text-[#0B1F4B] shadow-lg flex items-center justify-center absolute top-1/2 -translate-y-1/2 -translate-x-1/2">
            <MoveHorizontal className="w-4 h-4" />
          </div>
        </div>

        <input
          type="range"
          min={2}
          max={98}
          value={position}
          onChange={(e) => setPosition(Number(e.target.value))}
          className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
          aria-label="مقایسه قبل و بعد از اورهال"
        />
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400 text-center">
        اسلایدر را بکشید تا وضعیت قبل و بعد از اورهال RCG را مقایسه کنید.
      </p>
    </div>
  );
};
