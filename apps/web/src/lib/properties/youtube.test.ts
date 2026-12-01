import { describe, expect, it } from 'vitest';

import { youtubeVideoId } from './youtube';

const ID = 'dQw4w9WgXcQ';

describe('youtubeVideoId', () => {
  it.each([
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?feature=share&v=${ID}`,
    `https://m.youtube.com/watch?v=${ID}&t=30s`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube.com/live/${ID}`,
    ` https://WWW.YouTube.com/watch?v=${ID} `,
  ])('reads the video id from %s', (url) => {
    expect(youtubeVideoId(url)).toBe(ID);
  });

  it.each([
    'no es un link',
    `http://youtu.be/${ID}`,
    `https://evil.com/watch?v=${ID}`,
    `https://youtube.com.evil.com/watch?v=${ID}`,
    'https://www.youtube.com/@norde',
    'https://www.youtube.com/watch',
    'https://youtu.be/corto',
    `https://youtu.be/${ID}"><script>`,
    `https://vimeo.com/${ID}`,
  ])('returns undefined for %s', (url) => {
    expect(youtubeVideoId(url)).toBeUndefined();
  });
});
