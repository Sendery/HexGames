import React, { useRef, useState } from 'react';
import { t } from '../i18n';
import { isSafeMediaUrl } from '../services/hexCore';
import { CloseIcon, UploadIcon } from './icons';

const MAX_BYTES = 4 * 1024 * 1024;

/** Reads an image file as a data URL (kept inside the project JSON, like the map image). */
export const readImageFile = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) return reject(new Error(t('Please choose a valid GIF/image file.')));
    if (file.size > MAX_BYTES) return reject(new Error(t('Images must be smaller than 4 MB.')));
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(t('Could not read the file.')));
    reader.readAsDataURL(file);
  });

const inputClass =
  'w-full px-2.5 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-md text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500';

/** One image: preview, URL field and upload button. */
export const ImageField: React.FC<{
  value: string;
  onChange: (value: string) => void;
  label: string;
  onError: (message: string) => void;
}> = ({ value, onChange, label, onError }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(value.startsWith('data:') ? '' : value);
  const commitUrl = () => {
    const v = draft.trim();
    if (v && !isSafeMediaUrl(v)) return onError(t('Image must be an https://, http:// or / URL.'));
    onChange(v);
  };
  return (
    <div className="space-y-1.5">
      <span className="block text-xs font-medium text-slate-400">{label}</span>
      <div className="flex gap-2 items-start">
        <div className="w-20 h-20 shrink-0 rounded-lg border border-slate-800 bg-slate-950 overflow-hidden flex items-center justify-center">
          {value ? (
            <img src={value} alt="" className="w-full h-full object-cover" />
          ) : (
            <span className="text-[10px] text-slate-500 px-1 text-center">{t('No image')}</span>
          )}
        </div>
        <div className="flex-grow space-y-1.5 min-w-0">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitUrl}
            placeholder={value.startsWith('data:') ? t('Uploaded image') : 'https://…'}
            className={inputClass}
          />
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex items-center gap-1 px-2 py-1 text-xs text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-md"
            >
              <UploadIcon className="w-3.5 h-3.5" /> {t('Upload')}
            </button>
            {value && (
              <button
                type="button"
                onClick={() => {
                  setDraft('');
                  onChange('');
                }}
                className="flex items-center gap-1 px-2 py-1 text-xs text-slate-300 hover:text-white hover:bg-slate-800 rounded-md"
              >
                <CloseIcon className="w-3.5 h-3.5" /> {t('Remove')}
              </button>
            )}
          </div>
        </div>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          try {
            onChange(await readImageFile(file));
            setDraft('');
          } catch (err) {
            onError(err instanceof Error ? err.message : String(err));
          }
        }}
      />
    </div>
  );
};

/** A list of images (gallery): thumbnails with remove buttons, plus upload / URL. */
export const ImageGalleryField: React.FC<{
  values: string[];
  onChange: (values: string[]) => void;
  label: string;
  onError: (message: string) => void;
  max?: number;
}> = ({ values, onChange, label, onError, max = 12 }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState('');
  const add = (v: string) => {
    if (values.length >= max) return onError(t('You can add up to {n} images.', { n: max }));
    onChange([...values, v]);
  };
  return (
    <div className="space-y-1.5">
      <span className="block text-xs font-medium text-slate-400">
        {label} <span className="text-slate-500 tabular-nums">({values.length})</span>
      </span>
      {values.length > 0 && (
        <div className="grid grid-cols-4 gap-1.5">
          {values.map((src, i) => (
            <div key={`${i}-${src.length}`} className="relative group aspect-square rounded-md overflow-hidden border border-slate-800 bg-slate-950">
              <img src={src} alt="" className="w-full h-full object-cover" />
              <button
                type="button"
                onClick={() => onChange(values.filter((_, j) => j !== i))}
                aria-label={t('Remove image')}
                className="absolute top-1 right-1 p-0.5 rounded bg-slate-950/80 text-slate-200 hover:text-white opacity-80 group-hover:opacity-100"
              >
                <CloseIcon className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="flex gap-1.5">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const v = url.trim();
            if (!v) return;
            if (!isSafeMediaUrl(v)) return onError(t('Image must be an https://, http:// or / URL.'));
            add(v);
            setUrl('');
          }}
          placeholder={t('Image URL, then Enter')}
          className={inputClass}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex items-center gap-1 px-2 py-1 text-xs text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-md shrink-0"
        >
          <UploadIcon className="w-3.5 h-3.5" /> {t('Upload')}
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          try {
            const urls = await Promise.all(files.map(readImageFile));
            const room = Math.max(0, max - values.length);
            if (urls.length > room) onError(t('You can add up to {n} images.', { n: max }));
            onChange([...values, ...urls.slice(0, room)]);
          } catch (err) {
            onError(err instanceof Error ? err.message : String(err));
          }
        }}
      />
    </div>
  );
};
