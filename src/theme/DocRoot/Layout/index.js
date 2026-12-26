import React from 'react';
import Layout from '@theme-original/DocRoot/Layout';
import CarbonAds from '@site/src/components/CarbonAds';

// Rendered after the docs columns so a tall ad can span all of them. Small ads
// are placed over the sidebar instead; see the component's styles.
export default function LayoutWrapper(props) {
  return (
    <>
      <Layout {...props} />
      <CarbonAds />
    </>
  );
}
