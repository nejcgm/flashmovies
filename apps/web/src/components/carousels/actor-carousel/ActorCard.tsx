import ChartIcon from "../../../assets/chart.png";
import { triggerContextAdRedirectDirect } from '../../../utils/contextAdRedirect';
import { useAdTracker } from '../../../context/AdTrackerContext';
import { useUser } from '../../../context/UserContext';
import { ClickTypeEnum } from '../../../interfaces/analytics/index.ts';
import { LazyImage } from "../../media";
import { useNavigate } from "react-router-dom";
import { movieInfoPath } from "../../../utils/titleUrl.ts";

const PersonPlaceholder = "/dark-mode-avatar-placeholder.png";

interface ActorCardProps {
  popularity: number | null;
  image: string;
  name: string;
  job: string;
  actorId: string;
  media: string;
}

export function ActorCard({
  popularity,
  image,
  name,
  job,
  actorId,
  media,
}: ActorCardProps) {
  const navigate = useNavigate();
  const { incrementClick } = useAdTracker();
  const { isPro } = useUser();
  
  const handleActorClick = () => {
    triggerContextAdRedirectDirect({
      eventLabel: 'actor_card_click',
      movieTitle: name,
      movieId: actorId,
      clickType: ClickTypeEnum.MOVIE_CARD,
      isPro
    }, incrementClick);
    navigate(movieInfoPath(media, actorId));
  };

  return (
    <>
      <button 
        className="max-w-[200px] min-w-[150px] md:min-w-[180px] xl:min-w-[200px] w-full text-white font-roboto flex flex-col items-center group transition-colors duration-300"
        onClick={handleActorClick}
      >
        <div className="relative">
          <div className="aspect-square overflow-hidden rounded-full">
            <LazyImage
              className="object-cover w-[120px] sm:w-full sm:h-full"
              src={image ? `https://image.tmdb.org/t/p/w500/${image}` : PersonPlaceholder}
              alt={`${name || 'Actor'} photo HD streaming free streaming`}
              placeholder={PersonPlaceholder}
            />
            <div className="absolute inset-0 bg-black bg-opacity-0 group-hover:bg-opacity-30 transition-all duration-300 rounded-full"></div>
          </div>
        </div>
        <div className="mt-[8px] flex w-full items-center">
          <div className="justify-end flex w-[54%] text-[12px] sm:text-[16px]">
            {popularity && popularity.toFixed(0)}
          </div>
          <img className="w-[24px] sm:w-[32px]" src={ChartIcon} alt="HD streaming" />
        </div>
        <div className="text-[14px] sm:text-[16px] group-hover:text-[#f5c518] transition-colors duration-300 font-medium">{name}</div>
        <div className="text-[#BBBBBB] text-[12px] sm:text-[16px] group-hover:text-white transition-colors duration-300">{job}</div>
      </button>
    </>
  );
};

