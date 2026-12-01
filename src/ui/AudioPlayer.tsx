import { T } from './components';
export function AudioPlayer({ name }: { src: string; name: string }) {
  return <T v="label">{name}</T>;
}
export function openDataUrl(_url: string, _name: string) {
  return false;
}
