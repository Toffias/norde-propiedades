import { describe, expect, it } from 'vitest';

import { htmlToText, normalizeRichText, sanitizeRichText } from './rich-text';

describe('htmlToText', () => {
  it('leaves plain text untouched, line breaks included', () => {
    expect(htmlToText('Casa en Liniers\n\nCon cochera')).toBe('Casa en Liniers\n\nCon cochera');
  });

  it('turns the HTML of a Tokko description into paragraphs', () => {
    const html =
      '<br> <div><span style="font-size: 14px;">Casa 5 ambientes</span></div><div><br></div>' +
      '<div>Subsuelo: garage para 4 autos</div><div><br></div><div>Planta Baja: living.&nbsp;' +
      '<span style="font-size: 14px;">Cocina</span></div>';
    expect(htmlToText(html)).toBe(
      'Casa 5 ambientes\n\nSubsuelo: garage para 4 autos\n\nPlanta Baja: living. Cocina',
    );
  });

  it('turns list items into bullets', () => {
    expect(htmlToText('<ul><li>Patio</li><li>Quincho</li></ul>')).toBe('• Patio\n• Quincho');
  });

  it('decodes named and numeric entities', () => {
    expect(htmlToText('Ba&ntilde;o &amp; cocina &#8211; 2&#x00BA; piso &aacute;tico')).toBe(
      'Baño & cocina – 2º piso ático',
    );
  });

  it('keeps escaped markup as text instead of parsing it', () => {
    expect(htmlToText('&lt;b&gt;no es negrita&lt;/b&gt;')).toBe('<b>no es negrita</b>');
  });

  it('keeps a "<" that does not open a tag', () => {
    expect(htmlToText('A < 5 cuadras del subte')).toBe('A < 5 cuadras del subte');
  });

  it('drops scripts, styles and comments with their content', () => {
    expect(htmlToText('Hola<script>alert(1)</script><style>p{}</style><!-- nota --> mundo')).toBe(
      'Hola mundo',
    );
  });

  it('leaves unknown entities as they are', () => {
    expect(htmlToText('R&D &foo; &#0;')).toBe('R&D &foo; &#0;');
  });
});

describe('sanitizeRichText', () => {
  it('keeps the formatting the editor produces', () => {
    const html =
      '<p><strong>Dos</strong> <em>ambientes</em> <u>al frente</u></p>' +
      '<ul><li><p>Balcón</p></li></ul><ol><li>Baulera</li></ol>' +
      '<p><span style="font-size: 18px">Grande</span></p>';
    expect(sanitizeRichText(html)).toBe(html);
  });

  it('normalizes b and i and drops every other attribute', () => {
    expect(
      sanitizeRichText('<div class="x" onclick="alert(1)"><b id="a">Hola</b> <i>che</i></div>'),
    ).toBe('<div><strong>Hola</strong> <em>che</em></div>');
  });

  it('keeps the font size of a Tokko span and drops the rest of its style', () => {
    expect(sanitizeRichText('<span style="color: red; font-size: 14px;">Texto</span>')).toBe(
      '<span style="font-size: 14px">Texto</span>',
    );
  });

  it('drops font sizes out of range or with an unknown unit', () => {
    expect(sanitizeRichText('<span style="font-size: 90px">A</span>')).toBe('<span>A</span>');
    expect(sanitizeRichText('<span style="font-size: 12vw">A</span>')).toBe('<span>A</span>');
    expect(sanitizeRichText("<span style='font-size:1.25em'>A</span>")).toBe(
      '<span style="font-size: 1.25em">A</span>',
    );
  });

  it('removes scripts, event handlers, links and images', () => {
    expect(
      sanitizeRichText(
        'Hola<script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:x">link</a>' +
          '<iframe src="https://x"></iframe><!-- nota -->',
      ),
    ).toBe('Holalink');
  });

  it('keeps text that looks like markup escaped', () => {
    expect(sanitizeRichText('<p>&lt;script&gt; A < 5 cuadras & R&amp;D</p>')).toBe(
      '<p>&lt;script&gt; A &lt; 5 cuadras &amp; R&amp;D</p>',
    );
  });

  it('closes tags left open and ignores stray closing tags', () => {
    expect(sanitizeRichText('<ul><li><strong>Patio</ul></em>fin')).toBe(
      '<ul><li><strong>Patio</strong></li></ul>fin',
    );
  });

  it('turns plain text into paragraphs and line breaks', () => {
    expect(sanitizeRichText('Casa en Liniers\ncon patio\n\nCochera & quincho')).toBe(
      '<p>Casa en Liniers<br>con patio</p><p>Cochera &amp; quincho</p>',
    );
  });

  it('returns empty when there is no visible text', () => {
    expect(sanitizeRichText('<p></p><div><br></div>&nbsp;')).toBe('');
    expect(sanitizeRichText('   ')).toBe('');
  });

  it('keeps a Tokko description readable', () => {
    const html =
      'Al ingresar te recibe el living.&nbsp;<div><br></div><div>La propiedad cuenta&nbsp;' +
      '<span style="font-size: 14px;">con black out.&nbsp;</span></div>';
    expect(sanitizeRichText(html)).toBe(
      'Al ingresar te recibe el living.&nbsp;<div><br></div><div>La propiedad cuenta&nbsp;' +
        '<span style="font-size: 14px">con black out.&nbsp;</span></div>',
    );
  });
});

describe('normalizeRichText', () => {
  it('keeps plain text as it is, trimmed', () => {
    expect(normalizeRichText('  Casa en Liniers\n\ncon patio  ')).toBe(
      'Casa en Liniers\n\ncon patio',
    );
  });

  it('sanitizes HTML', () => {
    expect(normalizeRichText('<p onclick="x"><b>Hola</b></p>')).toBe(
      '<p><strong>Hola</strong></p>',
    );
  });

  it('returns empty for HTML without visible text', () => {
    expect(normalizeRichText('<p></p>')).toBe('');
  });
});
