export { default as FeatureRequestsTab, FeatureRequestsTab as FeatureRequestsTabComponent } from './components/FeatureRequestsTab';
export type { FeatureRequestsTabProps } from './components/FeatureRequestsTab';

export {
  default as FeatureRequestModal,
  COMMIT_PUSH_POSTFIX,
  hasCommitPushPostfix,
  stripCommitPushPostfix,
  withCommitPushPostfix,
} from './components/FeatureRequestModal';
export type { FeatureRequestFormValues } from './components/FeatureRequestModal';

export { default as SuggestionCapture } from './components/SuggestionCapture';
export type { SuggestionCaptureProps } from './components/SuggestionCapture';

export * from './components/suggestionPath';
export * from './api/featureRequestApi';
