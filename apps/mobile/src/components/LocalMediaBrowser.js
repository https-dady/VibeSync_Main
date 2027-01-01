import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { colors, radius, spacing } from '../theme';
import AppText from './AppText';
import Badge from './Badge';
import Button from './Button';
import Icon from './Icon';
import Input from './Input';
import {
  getMediaPermissionState,
  pickMultipleMediaFiles,
  queryDeviceMediaLibrary,
  requestMediaPermissions,
} from '../services/localMedia';
import { formatBytes, formatDuration } from '../utils/format';

const ROW_HEIGHT = 68;
const FILTER_OPTIONS = [
  { key: 'all', label: 'All' },
  { key: 'audio', label: 'Audio' },
  { key: 'video', label: 'Video' },
];

export default function LocalMediaBrowser({
  onConfirmSelection,
  busy = false,
  confirmLabel = 'Add selected',
  hint = '',
}) {
  const [permission, setPermission] = useState(null);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selectedMap, setSelectedMap] = useState(() => new Map());
  const [errorMessage, setErrorMessage] = useState('');
  const [pickingSystem, setPickingSystem] = useState(false);

  const loadLibrary = useCallback(async (activeFilter = filter, activeSearch = search) => {
    setLoading(true);
    setErrorMessage('');
    try {
      const state = await getMediaPermissionState();
      setPermission(state);
      if (Platform.OS === 'android' && !state.granted) {
        setItems([]);
        setTotalCount(0);
        return;
      }
      const res = await queryDeviceMediaLibrary({
        mediaType: activeFilter,
        query: activeSearch,
        limit: 250,
        offset: 0,
      });
      setItems(res.items || []);
      setTotalCount(res.totalCount || 0);
    } catch (caught) {
      setErrorMessage(caught?.message || 'Unable to scan local media on this device.');
    } finally {
      setLoading(false);
    }
  }, [filter, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadLibrary(filter, search);
    }, search ? 200 : 0);
    return () => clearTimeout(timer);
  }, [filter, search, loadLibrary]);

  const handleRequestPermission = async () => {
    try {
      const next = await requestMediaPermissions();
      setPermission(next);
      if (next.granted) {
        await loadLibrary(filter, search);
      } else {
        setErrorMessage('Media access permission was declined. You can still select multiple files using System File Picker below.');
      }
    } catch (caught) {
      setErrorMessage(caught?.message || 'Could not request storage permission.');
    }
  };

  const toggleItem = useCallback((item) => {
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(item.uri)) {
        next.delete(item.uri);
      } else {
        next.set(item.uri, item);
      }
      return next;
    });
  }, []);

  const selectAllVisible = useCallback(() => {
    setSelectedMap((prev) => {
      const next = new Map(prev);
      for (const item of items) {
        if (!item.corrupted) next.set(item.uri, item);
      }
      return next;
    });
  }, [items]);

  const clearSelection = useCallback(() => {
    setSelectedMap(new Map());
  }, []);

  const openSystemMultiPicker = async () => {
    setPickingSystem(true);
    setErrorMessage('');
    try {
      const result = await pickMultipleMediaFiles();
      if (result.canceled) return;
      if (result.invalidFiles.length > 0) {
        setErrorMessage(
          `Skipped ${result.invalidFiles.length} unreadable or empty file(s): ${result.invalidFiles.slice(0, 3).join(', ')}`,
        );
      }
      if (result.items.length > 0) {
        // Pre-populate selection AND allow immediate queueing without losing existing choices
        setSelectedMap((prev) => {
          const next = new Map(prev);
          for (const entry of result.items) {
            next.set(entry.uri, entry);
          }
          return next;
        });
        // Add directly to list so the user can inspect or immediately confirm
        setItems((prev) => {
          const existingUris = new Set(prev.map((x) => x.uri));
          const fresh = result.items.filter((x) => !existingUris.has(x.uri));
          return [...fresh, ...prev];
        });
      }
    } catch (caught) {
      setErrorMessage(caught?.message || 'File picker could not open.');
    } finally {
      setPickingSystem(false);
    }
  };

  const selectedArray = useMemo(() => Array.from(selectedMap.values()), [selectedMap]);

  const handleConfirm = async () => {
    if (!selectedArray.length || busy) return;
    await onConfirmSelection?.(selectedArray);
    setSelectedMap(new Map());
  };

  const renderItem = useCallback(
    ({ item }) => {
      const isSelected = selectedMap.has(item.uri);
      return (
        <Pressable
          onPress={() => toggleItem(item)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: isSelected }}
          style={({ pressed }) => [
            styles.row,
            isSelected && styles.rowSelected,
            pressed && { opacity: 0.85 },
          ]}
        >
          <View style={[styles.checkbox, isSelected && styles.checkboxSelected]}>
            {isSelected ? <Icon name="check" size={13} color={colors.black} /> : null}
          </View>
          <View style={styles.mediaIcon}>
            <Icon
              name={item.mediaType === 'audio' ? 'music' : 'video'}
              size={16}
              color={isSelected ? colors.orange : colors.textMuted}
            />
          </View>
          <View style={styles.meta}>
            <AppText variant="label" numberOfLines={1} color={isSelected ? colors.offWhite : undefined}>
              {item.title}
            </AppText>
            <AppText variant="caption" color={colors.textMuted} numberOfLines={1}>
              {item.mediaType.toUpperCase()}
              {item.durationMs > 0 ? ` · ${formatDuration(item.durationMs)}` : ''}
              {item.sizeBytes > 0 ? ` · ${formatBytes(item.sizeBytes)}` : ''}
            </AppText>
          </View>
        </Pressable>
      );
    },
    [selectedMap, toggleItem],
  );

  return (
    <View style={styles.container}>
      {hint ? (
        <AppText variant="caption" color={colors.textMuted} style={styles.hint}>
          {hint}
        </AppText>
      ) : null}

      <View style={styles.topActions}>
        <Button
          title={pickingSystem ? 'Opening Picker…' : 'System File Picker (Multi-Select)'}
          icon="plus"
          variant="secondary"
          onPress={openSystemMultiPicker}
          loading={pickingSystem}
          disabled={pickingSystem || busy}
          style={{ flex: 1 }}
        />
      </View>

      {Platform.OS === 'android' && permission && !permission.granted ? (
        <View style={styles.permissionCard}>
          <Icon name="headphones" size={18} color={colors.yellow} />
          <View style={{ flex: 1 }}>
            <AppText variant="label">Browse Device Audio & Video</AppText>
            <AppText variant="caption" color={colors.textMuted}>
              Allow media library permission to browse offline tracks & videos here, or use System File Picker above.
            </AppText>
          </View>
          <Button title="Allow" size="sm" onPress={handleRequestPermission} />
        </View>
      ) : (
        <>
          <View style={styles.filterBar}>
            <View style={styles.filterPills}>
              {FILTER_OPTIONS.map((opt) => (
                <Pressable
                  key={opt.key}
                  onPress={() => setFilter(opt.key)}
                  style={[styles.filterPill, filter === opt.key && styles.filterPillActive]}
                >
                  <AppText
                    variant="micro"
                    color={filter === opt.key ? colors.black : colors.textMuted}
                  >
                    {opt.label.toUpperCase()}
                  </AppText>
                </Pressable>
              ))}
            </View>
            {items.length > 0 ? (
              <View style={styles.bulkActions}>
                <Pressable onPress={selectAllVisible} hitSlop={8}>
                  <AppText variant="micro" color={colors.yellow}>
                    SELECT ALL ({items.length})
                  </AppText>
                </Pressable>
                {selectedArray.length > 0 ? (
                  <Pressable onPress={clearSelection} hitSlop={8}>
                    <AppText variant="micro" color={colors.orange}>
                      CLEAR
                    </AppText>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </View>

          <Input
            value={search}
            onChangeText={setSearch}
            placeholder="Filter by title or artist..."
            leftIcon="search"
            style={{ marginBottom: spacing.xs }}
          />
        </>
      )}

      {errorMessage ? (
        <View style={styles.errorBanner}>
          <Icon name="close" size={14} color={colors.orange} />
          <AppText variant="caption" color={colors.orange} style={{ flex: 1 }}>
            {errorMessage}
          </AppText>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.loadingState}>
          <ActivityIndicator color={colors.orange} />
          <AppText variant="caption" color={colors.textMuted}>
            Scanning local media…
          </AppText>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.uri || item.id}
          renderItem={renderItem}
          style={styles.list}
          initialNumToRender={14}
          maxToRenderPerBatch={14}
          windowSize={7}
          removeClippedSubviews={Platform.OS === 'android'}
          getItemLayout={(_, index) => ({
            length: ROW_HEIGHT,
            offset: ROW_HEIGHT * index,
            index,
          })}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Icon name="music" size={24} color={colors.textFaint} />
              <AppText variant="caption" color={colors.textMuted} style={{ textAlign: 'center' }}>
                {permission && !permission.granted
                  ? 'Use System File Picker above to select 1 or multiple files.'
                  : totalCount === 0
                    ? 'No local audio or video matched. Try System File Picker above.'
                    : 'No matching tracks found.'}
              </AppText>
            </View>
          }
        />
      )}

      {selectedArray.length > 0 ? (
        <View style={styles.footerBar}>
          <Badge label={`${selectedArray.length} SELECTED`} tone="yellow" />
          <Button
            title={`${confirmLabel} (${selectedArray.length})`}
            icon="plus"
            onPress={handleConfirm}
            loading={busy}
            disabled={busy}
            style={{ flex: 1 }}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  hint: {
    marginBottom: spacing.sm,
  },
  topActions: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  permissionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.modalCard,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    padding: spacing.sm,
    marginBottom: spacing.sm,
  },
  filterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  filterPills: {
    flexDirection: 'row',
    gap: 6,
  },
  filterPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.modalCard,
  },
  filterPillActive: {
    backgroundColor: colors.orange,
    borderColor: colors.orange,
  },
  bulkActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 8,
    borderRadius: radius.sm,
    backgroundColor: colors.orangeSoft,
    marginBottom: spacing.xs,
  },
  list: {
    maxHeight: 280,
  },
  loadingState: {
    height: 160,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyBox: {
    paddingVertical: 28,
    alignItems: 'center',
    gap: 8,
  },
  row: {
    height: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'transparent',
    marginBottom: 4,
  },
  rowSelected: {
    backgroundColor: colors.orangeSoft,
    borderColor: 'rgba(253,133,73,0.45)',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.black,
  },
  checkboxSelected: {
    backgroundColor: colors.orange,
    borderColor: colors.orange,
  },
  mediaIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  meta: {
    flex: 1,
  },
  footerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
