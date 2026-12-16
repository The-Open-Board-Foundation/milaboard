import { useCallback, useEffect, useRef, useState } from 'react';
import ToolbarModal from './ToolbarModal';
import { Search } from 'lucide-react';
import { api } from '../lib/api';
import { ICON_SIZE } from '../lib/uiScale';
import { Button, Input, Spinner } from '@the-open-board-foundation/milaboard-design/react';
import { stockImageFilePath, stockImagesPath } from '../../shared/api/routes';

export interface BoardImage {
  id: string;
  name: string;
  url: string;
}

interface StockPhoto {
  id: string;
  width: number;
  height: number;
  alt: string;
  photographer: string;
  photographerUrl: string;
  thumbnailUrl: string;
  fileUrl: string;
}

interface StockProviderMeta {
  id: string;
  name: string;
  url: string;
}

type Tab = 'recommended' | 'new' | 'board' | 'upload';

interface ImagePickerProps {
  left: number;
  top: number;
  boardImages: BoardImage[];
  onPickFiles: (files: File[]) => void;
  onClose: () => void;
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'recommended', label: 'Recommended' },
  { id: 'new', label: 'New' },
  { id: 'board', label: 'Board' },
  { id: 'upload', label: 'Upload your own' }
];

const SEARCH_DELAY_MS = 350;

const extensionFor = (type: string) => type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';

/** Illustration for the upload tab. Simple shapes drawn for this app. */
function UploadIllustration() {
  return (
    <svg viewBox="0 0 120 80" className="h-24 w-36" aria-hidden="true">
      <rect x="40" y="6" width="68" height="50" rx="3" className="fill-n-300" />
      <rect x="10" y="22" width="72" height="52" rx="3" className="fill-n-200 stroke-n-400" strokeWidth="2" />
      <circle cx="30" cy="38" r="6" className="fill-n-500" />
      <path d="M10 74 L38 48 L56 64 L66 56 L82 74 Z" className="fill-n-400" />
    </svg>
  );
}

export default function ImagePicker({ left, top, boardImages, onPickFiles, onClose }: ImagePickerProps) {
  const renderImageResults = () => (
    <div className="min-w-0 flex-1 overflow-y-auto py-4 pr-4">
      {error && <p role="alert" className="mb-2 text-ui-xs text-danger-text">{error}</p>}

      {usesStock && (
        <>
          {stockMessage && <p className="text-ui-sm text-menu-muted">{stockMessage}</p>}
          <div className="flex flex-col gap-1">
            {photos.map(photo => (
              <Button type="button" variant="ghost" size="small"
                key={photo.id}
                disabled={busyId !== null}
                onClick={() => pickFromUrl(`stock-${photo.id}`, stockImageFilePath(photo.fileUrl), `${provider?.id || 'stock'}-${photo.id}`)}
                className={`block w-full overflow-hidden bg-n-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-edge-focus ${busyId === `stock-${photo.id}` ? 'opacity-50' : ''}`}
                style={{ aspectRatio: photo.width && photo.height ? `${photo.width} / ${photo.height}` : '4 / 3' }}
              >
                <img
                  src={stockImageFilePath(photo.thumbnailUrl)}
                  alt={photo.alt || 'Stock photo'}
                  loading="lazy"
                  draggable={false}
                  className="h-full w-full object-cover"
                />
              </Button>
            ))}
          </div>
          {hasMore && (
            <Button type="button" variant="ghost" size="small"
              disabled={loading}
              onClick={() => load(page + 1)}
              className="mt-3 w-full rounded-ui-sm border border-menu-border py-2 text-ui-sm hover:bg-menu-hover disabled:opacity-50"
            >
              {loading ? 'Loading...' : 'Load more'}
            </Button>
          )}
          {loading && photos.length === 0 && <Spinner size="sm" label="Loading photos" className="text-menu-muted" />}
        </>
      )}

      {tab === 'board' && (
        localImages.length === 0
          ? <p className="text-ui-sm text-menu-muted">{query.trim() ? 'No board images match your search.' : 'This board has no images yet.'}</p>
          : <div className="flex flex-col gap-1">
            {localImages.map(image => (
              <Button type="button" variant="ghost" size="small"
                key={image.id}
                disabled={busyId !== null}
                onClick={() => pickFromUrl(`board-${image.id}`, image.url, image.name.replace(/\.[^.]+$/, '') || 'image')}
                className={`block w-full overflow-hidden bg-n-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-edge-focus ${busyId === `board-${image.id}` ? 'opacity-50' : ''}`}
              >
                <img src={image.url} alt={image.name} loading="lazy" draggable={false} className="w-full" />
              </Button>
            ))}
          </div>
      )}

      {!searching && tab === 'upload' && (
        <div className="flex h-full flex-col items-center justify-center gap-6 px-4 text-center">
          <UploadIllustration />
          <Button type="button" variant="ghost" size="small"
            onClick={() => fileInputRef.current?.click()}
            className="w-full rounded-ui-xs bg-promo py-2 text-ui-md font-semibold text-white hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-edge-focus"
          >
            Upload an image
          </Button>
          <p className="text-ui-xs text-menu-muted">Tip: the easiest way to upload an image is to drag it straight into a board.</p>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            aria-label="Choose images to upload"
            onChange={event => {
              const files = Array.from(event.currentTarget.files || []);
              event.currentTarget.value = '';
              if (files.length) { onPickFiles(files); onClose(); }
            }}
          />
        </div>
      )}
    </div>
  );

  const [tab, setTab] = useState<Tab>(() => boardImages.length ? 'board' : 'upload');
  const [query, setQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [photos, setPhotos] = useState<StockPhoto[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [provider, setProvider] = useState<StockProviderMeta | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const requestRef = useRef(0);
  const imageRequestRef = useRef<AbortController | null>(null);
  useEffect(() => () => { imageRequestRef.current?.abort(); }, []);

  const usesStock = tab === 'recommended' || tab === 'new';
  const searching = usesStock && activeQuery !== '';
  const mode = searching ? 'search' : tab;
  const localImages = boardImages.filter(image => image.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));

  useEffect(() => {
    const timer = setTimeout(() => setActiveQuery(query.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const load = useCallback(async (nextPage: number) => {
    const requestId = ++requestRef.current;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ mode, page: String(nextPage) });
      if (mode === 'search') params.set('query', activeQuery);
      const result = await api.get(`${stockImagesPath}?${params}`);
      if (requestId !== requestRef.current) return;
      setConfigured(result.configured !== false);
      if (result.provider) setProvider(result.provider);
      setPhotos(current => nextPage === 1 ? result.photos : [...current, ...result.photos]);
      setHasMore(Boolean(result.hasMore));
      setPage(nextPage);
    } catch (caught: any) {
      if (requestId !== requestRef.current) return;
      setError(caught?.message || 'Stock photos could not be loaded.');
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, [activeQuery, mode]);

  useEffect(() => {
    if (!usesStock) return;
    const timer = setTimeout(() => { void load(1); }, 0);
    return () => clearTimeout(timer);
  }, [load, usesStock]);

  const pickFromUrl = async (key: string, url: string, name: string) => {
    if (imageRequestRef.current) return;
    const controller = new AbortController();
    imageRequestRef.current = controller;
    setBusyId(key);
    setError('');
    try {
      const response = await fetch(url, { credentials: 'same-origin', signal: controller.signal });
      if (!response.ok) throw new Error('The image could not be loaded.');
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      onPickFiles([new File([blob], `${name}.${extensionFor(blob.type)}`, { type: blob.type })]);
      onClose();
    } catch (caught: any) {
      if (!controller.signal.aborted) {
        setError(caught?.message || 'The image could not be loaded.');
        setBusyId(null);
      }
    } finally {
      if (imageRequestRef.current === controller) imageRequestRef.current = null;
    }
  };

  const stockMessage = !configured
    ? 'Stock photos are not set up on this server.'
    : !loading && !error && photos.length === 0 ? 'No photos found.' : '';

  return (
    <ToolbarModal label="Add image" onClose={onClose}
      surfaceClass="fixed inset-auto m-0 h-116 w-112 overflow-hidden rounded-ui-md bg-menu text-menu-text shadow-xl"
      style={{ left, top, maxWidth: `calc(100dvw - ${left + 8}px)`, maxHeight: `calc(100dvh - ${top + 8}px)` }}>
      <div className="flex h-full flex-col">
        <div className="flex shrink-0 items-center justify-between px-3 py-1">
          <h2 className="font-semibold">Add image</h2>
          <Button type="button" variant="ghost" data-toolbar-modal-close onClick={onClose}>Close</Button>
        </div>
        <div className="flex min-h-0 flex-1">
          <div className="flex w-[42%] min-w-0 shrink-0 flex-col overflow-y-auto p-2 sm:p-4">
            <div role="tablist" aria-orientation="vertical" className="flex flex-col gap-1">
              {TABS.map(item => (
                <Button
                  key={item.id}
                  role="tab"
                  variant="ghost"
                  size="small"
                  aria-selected={!searching && tab === item.id}
                  onClick={() => {
                    if (tab === item.id) return;
                    requestRef.current += 1;
                    setError('');
                    setLoading(false);
                    setQuery('');
                    setActiveQuery('');
                    setPhotos([]);
                    setHasMore(false);
                    setTab(item.id);
                  }}
                  className={`rounded-ui-sm px-3 py-2 text-left text-ui-sm whitespace-normal hover:bg-menu-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-edge-focus ${!searching && tab === item.id ? 'bg-menu-hover' : ''}`}
                >
                  {item.label}
                </Button>
              ))}
            </div>
            <div className="mt-auto flex flex-col gap-3">
              {usesStock && configured && provider && (
                <p className="text-ui-xs text-menu-muted">
                  Free photos provided by{' '}
                  <a href={provider.url} target="_blank" rel="noopener noreferrer" className="underline">{provider.name}</a>
                </p>
              )}
              {(tab === 'board' || (usesStock && configured)) && (
                <label className="flex items-center rounded-ui-sm border border-menu-border bg-menu-input px-2">
                  <Input
                    type="text"
                    value={query}
                    onChange={event => { setPhotos([]); setHasMore(false); setQuery(event.target.value); }}
                    placeholder={tab === 'board' ? 'Search board images' : 'Search stock images'}
                    aria-label={tab === 'board' ? 'Search board images' : 'Search stock images'}
                    maxLength={100}
                    className="h-8 min-w-0 flex-1 bg-transparent text-ui-xs outline-none placeholder:text-menu-muted"
                  />
                  <Search size={ICON_SIZE.sm} className="shrink-0 text-menu-muted" aria-hidden="true" />
                </label>
              )}
            </div>
          </div>

          {renderImageResults()}
        </div>
      </div>
    </ToolbarModal>
  );
}
