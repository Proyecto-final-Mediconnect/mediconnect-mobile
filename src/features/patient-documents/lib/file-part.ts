import { File } from 'expo-file-system';

import type { PickedFile } from '../types';

/**
 * El archivo elegido como parte de un multipart, en la forma que acepta el
 * `fetch` de Expo (ENG-250).
 *
 * Desde SDK 54 el `fetch` global es `expo/fetch`, que arma el multipart en
 * JavaScript: solo acepta partes con `bytes()` (o un `Blob`). El
 * `{ uri, name, type }` de React Native lo rechaza con "Unsupported
 * FormDataPart implementation" antes de mandar nada, y el paciente veía "No
 * pudimos conectarnos". `name` y `type` salen en el `Content-Disposition` y el
 * `Content-Type` de la parte; los bytes se leen del disco recién al mandar.
 * El tope de 10 MB ya se chequeó al elegir el archivo.
 *
 * No es un `Blob`, de ahí el cast: `FormData.append` lo pasa tal cual.
 */
export function filePart(file: PickedFile): Blob {
  const enDisco = new File(file.uri);
  return {
    name: file.name,
    type: file.mimeType,
    bytes: () => enDisco.bytes(),
  } as unknown as Blob;
}
