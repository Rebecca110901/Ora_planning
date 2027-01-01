import { Redirect } from 'expo-router';

/** Istoricul antrenamentelor s-a mutat în Movement › Progress. */
export default function OldHistory() {
  return <Redirect href={{ pathname: '/movement', params: { tab: 'progress' } }} />;
}
