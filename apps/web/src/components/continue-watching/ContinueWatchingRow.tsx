import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { useNavigate } from "react-router-dom";
import { ChevroneLeft, ChevroneRight } from "../carousels/components";
import { LazyImage } from "../media";
import {
  CONTINUE_WATCHING_EVENT,
  CONTINUE_WATCHING_LIMIT,
  CONTINUE_WATCHING_TITLE,
  posterSrc,
  readContinueWatchingInBrowser,
  removeContinueWatchingInBrowser,
  type ContinueWatchingEntry,
} from "../../utils/continueWatching.ts";
import {
  trackContinueWatchingClick,
  trackContinueWatchingShown,
} from "../../utils/pwaAnalytics.ts";
import { fullMoviePath } from "../../utils/titleUrl.ts";

export function ContinueWatchingRow({
  shownRef,
}: {
  shownRef?: MutableRefObject<boolean>;
} = {}) {
  const navigate = useNavigate();
  const [items, setItems] = useState<ContinueWatchingEntry[]>(() => readContinueWatchingInBrowser());
  const scrollContainer = useRef<HTMLDivElement>(null);
  const [showPrevButton, setShowPrevButton] = useState(false);
  const [showNextButton, setShowNextButton] = useState(false);
  const [isScrolling, setIsScrolling] = useState(false);
  const localShown = useRef(false);
  const shown = shownRef ?? localShown;

  useEffect(() => {
    const refresh = () => setItems(readContinueWatchingInBrowser());
    window.addEventListener(CONTINUE_WATCHING_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(CONTINUE_WATCHING_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  useEffect(() => {
    if (shown.current || items.length === 0) return;
    if (trackContinueWatchingShown(items.length)) shown.current = true;
  }, [items, shown]);

  useEffect(() => {
    const handleScroll = () => {
      const container = scrollContainer.current;
      if (!container) return;
      setShowPrevButton(container.scrollLeft > 0);
      setShowNextButton(container.scrollLeft + container.offsetWidth < container.scrollWidth);
    };
    const container = scrollContainer.current;
    if (container) {
      container.addEventListener("scroll", handleScroll);
      handleScroll();
    }
    return () => {
      container?.removeEventListener("scroll", handleScroll);
    };
  }, [items]);

  if (items.length === 0) return null;
  const visible = items.slice(0, CONTINUE_WATCHING_LIMIT);

  const scrollByPage = (direction: -1 | 1) => {
    const container = scrollContainer.current;
    if (!container) return;
    setIsScrolling(true);
    container.scrollBy({
      left: direction * (container.clientWidth - 100),
      behavior: "smooth",
    });
    window.setTimeout(() => setIsScrolling(false), 500);
  };

  const openItem = (item: ContinueWatchingEntry, position: number) => {
    trackContinueWatchingClick({ id: item.id, type: item.type, position });
    navigate(fullMoviePath(item.type, item.id));
  };

  return (
    <div className="mt-9 sm:mt-[42px]">
      <div className="relative max-w-[1250px]">
        <div className="mb-[16px] flex flex-wrap items-end justify-between gap-x-4 gap-y-2 pl-0 pr-0 sm:px-0">
          <div className="min-w-0 flex-1 font-roboto text-[24px] font-bold text-[#F5C518] first-letter:uppercase sm:text-[32px]">
            {CONTINUE_WATCHING_TITLE}
          </div>
        </div>

        <div className="hidden sm:flex">
          {showPrevButton ? (
            <ChevroneLeft
              scrollToLeft={() => scrollByPage(-1)}
              timerActive={() => {}}
              isScrolling={isScrolling}
            />
          ) : null}
        </div>

        <div className="-mx-4 sm:mx-0">
          <div
            className="carousel scrollbar-hide relative flex w-full gap-4 overflow-x-auto pl-4 pr-8 sm:pl-0 sm:pr-0"
            ref={scrollContainer}
          >
            {visible.map((item, index) => {
              const position = index + 1;
              return (
                <div
                  key={`${item.type}-${item.id}`}
                  className="relative flex w-full min-w-[152px] max-w-[200px] flex-col md:min-w-[180px] xl:min-w-[200px]"
                  data-continue-id={item.id}
                  data-continue-type={item.type}
                  data-continue-position={position}
                >
                  <button
                    type="button"
                    onClick={() => openItem(item, position)}
                    className="group relative w-full text-left"
                  >
                    <LazyImage
                      className="h-[200px] w-full rounded-t-lg object-cover sm:h-[270px] xl:h-[300px]"
                      src={posterSrc(item.poster)}
                      alt={`watch ${item.title} for free on flashmovies`}
                    />
                    <div className="flex flex-1 flex-col rounded-b-lg bg-[#1A1A1A] px-2 py-5 font-roboto text-[13px] text-white transition-colors duration-300 group-hover:bg-[#2A2A2A] sm:text-[16px]">
                      <div className="mb-[4px] line-clamp-2 h-[48px] text-left font-medium">{item.title}</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${item.title}`}
                    onClick={() => {
                      setItems(removeContinueWatchingInBrowser(item.id, item.type));
                    }}
                    className="absolute right-2 top-2 z-20 flex h-7 w-7 items-center justify-center rounded-full bg-black/80 text-lg leading-none text-white hover:bg-[#f5c518] hover:text-black"
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="hidden sm:flex">
          {showNextButton ? (
            <ChevroneRight
              scrollToRight={() => scrollByPage(1)}
              timerActive={() => {}}
              isScrolling={isScrolling}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
