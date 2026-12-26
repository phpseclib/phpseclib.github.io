import React, {useEffect, useRef} from 'react';
import {useLocation} from '@docusaurus/router';
import styles from './styles.module.css';

const SCRIPT_URL =
  'https://cdn.carbonads.com/carbon.js?serve=CWBIC27W&placement=phpseclibcom&format=cover';

export default function CarbonAds() {
  const ref = useRef(null);
  const {pathname} = useLocation();

  // Docusaurus navigates client-side, so re-insert the script on every page
  // change to request a new ad.
  useEffect(() => {
    const container = ref.current;
    // The docs sidebar is hidden below 997px, so don't request an ad there.
    if (!container || !window.matchMedia('(min-width: 997px)').matches) {
      return undefined;
    }

    const script = document.createElement('script');
    script.id = '_carbonads_js';
    script.async = true;
    script.src = SCRIPT_URL;
    container.appendChild(script);

    return () => container.replaceChildren();
  }, [pathname]);

  return <div ref={ref} className={styles.ad} />;
}
