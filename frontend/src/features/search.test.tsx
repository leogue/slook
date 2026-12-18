import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { isView, readViewSearch } from './navigation';
import { fold, Highlighted } from './search';

const channel = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

describe('search address', () => {
  it('keeps the words and only identifiers as filters', () => {
    expect(readViewSearch({ q: 'budget T4', in: channel, from: 'x"><script>' })).toEqual({
      q: 'budget T4',
      in: channel,
      from: undefined,
    });
    expect(readViewSearch({ q: 'a'.repeat(300) }).q).toBeUndefined();
  });

  it('knows its views', () => {
    expect(['inbox', 'following', 'saved', 'search'].every(isView)).toBe(true);
    expect(isView('profile')).toBe(false);
  });
});

describe('matching', () => {
  it('ignores case and accents', () => {
    expect(fold('Réunion Équipe')).toBe('reunion equipe');
  });

  it('highlights every searched word, never as markup', () => {
    const { container } = render(
      <p>
        <Highlighted text="Le plan est validé, plan <b>final</b>" words="plan final" />
      </p>,
    );
    expect([...container.querySelectorAll('mark')].map((mark) => mark.textContent)).toEqual([
      'plan',
      'plan',
      'final',
    ]);
    expect(container.querySelector('b')).toBeNull();
  });

  it('highlights whole words, endings and accents aside', () => {
    const { container } = render(
      <p>
        <Highlighted text="Les Maquettes de la réunion, mai" words="maquette reunions ma" />
      </p>,
    );
    expect([...container.querySelectorAll('mark')].map((mark) => mark.textContent)).toEqual([
      'Maquettes',
      'réunion',
    ]);
  });
});
