import { describe, expect, it } from 'vitest';

import { convertFormDataAsync } from '../../../../node_modules/expo/src/winter/fetch/convertFormData';
import { filePart } from './file-part';

/*
 * ENG-250: el `fetch` de Expo arma el multipart con `convertFormDataAsync`. Se
 * prueba contra esa función de verdad: con el `{ uri, name, type }` de antes
 * tiraba "Unsupported FormDataPart implementation".
 */
describe('filePart', () => {
  const pdf = {
    uri: 'file:///cache/DocumentPicker/abc.pdf',
    name: 'Hemograma marzo.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 1234,
  };

  async function multipart(parte: unknown): Promise<string> {
    const form = { entries: () => [['file', parte]] } as unknown as FormData;
    const { body } = await convertFormDataAsync(form, 'LIMITE');
    return new TextDecoder().decode(body);
  }

  it('el fetch de Expo la acepta, con nombre, tipo y el contenido leído del disco', async () => {
    const texto = await multipart(filePart(pdf));

    expect(texto).toContain(
      'content-disposition: form-data; name="file"; filename="Hemograma%20marzo.pdf"',
    );
    expect(texto).toContain('content-type: application/pdf');
    expect(texto).toContain('file:///cache/DocumentPicker/abc.pdf');
  });

  it('la forma de React Native, la de antes, el fetch de Expo la rechaza', async () => {
    await expect(multipart({ uri: pdf.uri, name: pdf.name, type: pdf.mimeType })).rejects.toThrow(
      'Unsupported FormDataPart implementation',
    );
  });
});
