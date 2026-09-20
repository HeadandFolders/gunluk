import { ScrollView, StyleSheet } from 'react-native';

import { EmptyState } from '../../src/ui/components';
import { space } from '../../src/ui/theme';

export default function ReadScreen() {
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <EmptyState
        icon="newspaper-outline"
        title="Henüz okuma yok"
        body="Wi-Fi'ye bağlandığında ilgi alanlarına göre Substack yazıları toplanacak ve seviyene uygun kısa parçalar burada görünecek."
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, flexGrow: 1, justifyContent: 'center' },
});
