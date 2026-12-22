import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './index.css'; 
import { App } from './App';
import { getAdsterraConfig } from './config/adsterraConfig';
import { AdTrackerProvider } from './context/AdTrackerContext';
import { UserProvider } from './context/UserContext';
import { WatchlistProvider } from './context/WatchlistContext';
import { ProUpsellProvider } from './context/ProUpsellContext';
import { HelmetProvider } from 'react-helmet-async';
import { Snowfall } from 'react-snowfall';
import { AdsterraRedirect } from "./components";
import { normalizeInitialBrowserPath } from './utils/urlPath.ts';
import { captureBeforeInstallPrompt } from './utils/pwaInstall.ts';
import { registerServiceWorker } from './pwa/registerServiceWorker.ts';

captureBeforeInstallPrompt();
registerServiceWorker();

function Root() {
  const adsterraConfig = getAdsterraConfig();
  
  return (
    <HelmetProvider>
    <UserProvider>
    <WatchlistProvider>
    <AdTrackerProvider>
    <ProUpsellProvider>
      <Snowfall
        snowflakeCount={100}
        speed={[0.9, 1.7]}
        radius={[0.85, 1.25]}
        opacity={[0.13, 0.3]}
        wind={[-0.1, 0.4]}
      />
      <AdsterraRedirect enabled={adsterraConfig.enabled} />
      <App />
    </ProUpsellProvider>
    </AdTrackerProvider>
    </WatchlistProvider>
    </UserProvider>
    </HelmetProvider>
  );
}

normalizeInitialBrowserPath();

const rootElement = document.getElementById('root');
if (rootElement) {
  const root = createRoot(rootElement);
  root.render(
    <BrowserRouter>
      <Root />
    </BrowserRouter>
  );
}
