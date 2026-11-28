// One UI Kit bundle for every module: the module type in the product context picks the screen.
import React from 'react';
import ForgeReconciler, { Text, useProductContext } from '@forge/react';
import { Console } from './console';
import { Beacon, IssueAction, ItemPanel } from './item';

const App = () => {
  const context = useProductContext();
  const type = context?.extension?.type as string | undefined;
  if (!type) return null;
  if (type === 'jira:issueViewBackgroundScript' || type === 'confluence:backgroundScript') return <Beacon />;
  if (type === 'jira:globalPage') return <Console />;
  if (type === 'jira:issueAction') return <IssueAction />;
  if (type === 'jira:issueContext' || type === 'confluence:contentBylineItem') return <ItemPanel />;
  return <Text>Unknown module: {type}</Text>;
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
