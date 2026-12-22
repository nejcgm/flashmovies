import { ExternalLink } from "lucide-react";

interface NewTabWatchOverlayProps {
  href: string;
  posterUrl?: string;
}

export function NewTabWatchOverlay({ href, posterUrl }: NewTabWatchOverlayProps) {
  return (
    <div className="absolute inset-0 bg-black">
      {posterUrl ? (
        <img
          src={posterUrl}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : null}
      <div className="absolute inset-0 bg-black/80" />
      <div className="relative z-10 flex h-full items-center justify-center px-4">
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-lg bg-yellow-500 px-4 py-2.5 text-center text-sm font-semibold text-black shadow-lg transition hover:bg-yellow-400 sm:px-5 sm:py-3 sm:text-base"
        >
          Open in new tab to watch
          <ExternalLink className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" aria-hidden="true" />
        </a>
      </div>
    </div>
  );
}
