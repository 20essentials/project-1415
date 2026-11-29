const DEFAULT_OG_IMAGE_SRC = 'https://static.wixstatic.com/media/600582_2ed1ebb9a0974fb9a14673b7151c8273~mv2.jpg';
const DEFAULT_OG_IMAGE_ALT = 'Petals & Predators — carnivorous plants and flowers';

export interface OgImage {
  src: string;
  width: number;
  height: number;
  alt: string;
}

export function getOgImage(): OgImage {
  return {
    src: DEFAULT_OG_IMAGE_SRC,
    width: 1200,
    height: 630,
    alt: DEFAULT_OG_IMAGE_ALT,
  };
}
