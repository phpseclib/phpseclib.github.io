import React from 'react';
import Layout from '@theme-original/DocRoot/Layout';
import CarbonAds from '@site/src/components/CarbonAds';

// Rendered after the three docs columns so the ad bar spans all of them.
export default function LayoutWrapper(props) {
  return (
    <>
      <Layout {...props} />
      <CarbonAds />
    </>
  );
}
