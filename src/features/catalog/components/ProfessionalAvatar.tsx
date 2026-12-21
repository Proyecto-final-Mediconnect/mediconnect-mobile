import { Image, StyleSheet, Text, View } from 'react-native';

import { colors, fonts } from '../../../shared/ui/theme';
import { usePublicProfile } from '../hooks/use-catalog';
import { initialsOf } from '../lib/catalog';

interface ProfessionalAvatarProps {
  /**
   * `photoUrl: null` es que no tiene foto. Ausente es que no vino —los turnos
   * de `GET /appointments/me` no la traen (ENG-302)— y se busca con el `id`.
   */
  professional: { id?: string; firstName: string; lastName: string; photoUrl?: string | null };
  size?: number;
}

/**
 * La foto del profesional o, si no subió una, sus iniciales.
 *
 * ENG-302: si la foto no vino, se toma de su perfil público, con la misma
 * consulta —y la misma caché— que la pantalla de su perfil. Mientras carga, o si
 * falla, quedan las iniciales.
 */
export function ProfessionalAvatar({
  professional,
  size = 52,
}: ProfessionalAvatarProps): React.JSX.Element {
  const forma = { width: size, height: size, borderRadius: size / 2 };
  const traida = professional.photoUrl;
  const perfil = usePublicProfile(professional.id ?? '', traida === undefined);
  const photoUrl = traida !== undefined ? traida : (perfil.data?.photoUrl ?? null);

  if (photoUrl) {
    return (
      <Image
        source={{ uri: photoUrl }}
        style={[styles.foto, forma]}
        accessibilityIgnoresInvertColors
      />
    );
  }

  return (
    <View style={[styles.iniciales, forma]}>
      <Text style={[styles.texto, { fontSize: size * 0.38 }]}>{initialsOf(professional)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  foto: { backgroundColor: colors.lineSoft },
  iniciales: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceTeal,
  },
  texto: { fontFamily: fonts.display, color: colors.brandHover },
});
