import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button, Card } from '../ui/components';
import { colors, radius, space, type } from '../ui/theme';
import { getModelStatus, retryLocalModel, subscribeModel, type ModelStatus } from './runtime';

export function useModelStatus(): ModelStatus {
  const [status, setStatus] = useState(getModelStatus);
  useEffect(() => subscribeModel(setStatus), []);
  return status;
}

/** Download / load progress for the on-device correction model. Hidden once it is ready. */
export function ModelBanner() {
  const status = useModelStatus();
  if (status.phase === 'idle' || status.phase === 'ready') return null;

  const failed = status.phase === 'error';
  return (
    <Card style={failed ? styles.error : styles.card}>
      <Text style={[type.body, failed && { color: colors.danger }]}>{status.message}</Text>
      {status.phase === 'downloading' || status.phase === 'loading' ? (
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${Math.round(status.progress * 100)}%` }]} />
        </View>
      ) : null}
      {failed ? (
        <View style={styles.retry}>
          <Button label="Tekrar dene" icon="refresh" onPress={() => void retryLocalModel()} />
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: space.lg },
  error: { marginBottom: space.lg, borderColor: colors.danger },
  track: {
    marginTop: space.md,
    height: 6,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden',
  },
  fill: { height: '100%', backgroundColor: colors.accent },
  retry: { marginTop: space.md },
});
