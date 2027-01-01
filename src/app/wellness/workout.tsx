import { Redirect } from 'expo-router';

/** Antrenamentul activ s-a mutat în secțiunea Movement. */
export default function OldWorkout() {
  return <Redirect href="/movement/workout" />;
}
