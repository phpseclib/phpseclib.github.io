import React from 'react';
import Content from '@theme-original/DocSidebar/Desktop/Content';
import CarbonAds from '@site/src/components/CarbonAds';

// The sidebar is a full-height flex column, so the menu scrolls and the ad
// stays pinned below it.
export default function ContentWrapper(props) {
  return (
    <>
      <Content {...props} />
      <CarbonAds />
    </>
  );
}
