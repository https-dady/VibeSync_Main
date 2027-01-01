import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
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
  describeIntegrationMode,
  discoverSupportedApplications,
  getPlatformCompatibilityMatrix,
  identifyPlatformFromUrl,
  launchThirdPartyApp,
} from '../thirdParty';

const DRM_OPTIONS = [
  { value: '', label: 'None' },
  { value: 'widevine', label: 'Widevine' },
  { value: 'fairplay', label: 'FairPlay' },
];

export default function ThirdPartySourcePicker({
  defaultMediaType = 'video',
  submitting = false,
  onSubmitSource,
}) {
  const [discovering, setDiscovering] = useState(true);
  const [discovery, setDiscovery] = useState({
    installedApps: [],
    notInstalledPlatforms: [],
    nativeDiscoveryUsed: false,
  });
  const [selectedPlatform, setSelectedPlatform] = useState(null);
  const [showMatrix, setShowMatrix] = useState(false);

  const [urlForm, setUrlForm] = useState({
    title: '',
    artist: '',
    type: defaultMediaType,
    url: '',
    provider: '',
    drmScheme: '',
    drmLicenseUrl: '',
    drmCertificateUrl: '',
    drmContentId: '',
  });
  const [validationError, setValidationError] = useState('');

  useEffect(() => {
    let active = true;
    discoverSupportedApplications()
      .then((res) => {
        if (active) setDiscovery(res);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setDiscovering(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const identified = useMemo(() => {
    if (!urlForm.url.trim()) return null;
    return identifyPlatformFromUrl(urlForm.url);
  }, [urlForm.url]);

  const activePlatform = identified?.platform || selectedPlatform;
  const activeMode = activePlatform
    ? describeIntegrationMode(activePlatform.integrationMode)
    : null;

  const matrixRows = useMemo(() => getPlatformCompatibilityMatrix(), []);

  const handleSelectApp = (platform) => {
    setSelectedPlatform(platform);
    setValidationError('');
    setUrlForm((prev) => ({
      ...prev,
      type: platform?.mediaType || prev.type,
      artist: prev.artist || platform?.name || '',
      provider: platform?.providerId || '',
    }));
  };

  const handleOpenSelectedApp = async () => {
    if (!activePlatform) return;
    try {
      await launchThirdPartyApp({
        platformId: activePlatform.id,
        packageName: activePlatform.detectedPackage,
        url: urlForm.url.trim() || activePlatform.webUrl,
      });
    } catch (caught) {
      setValidationError(caught?.message || `Could not open ${activePlatform.name}`);
    }
  };

  const handleUrlChange = (nextUrl) => {
    setValidationError('');
    const parsed = nextUrl.trim() ? identifyPlatformFromUrl(nextUrl) : null;
    setUrlForm((prev) => ({
      ...prev,
      url: nextUrl,
      type: parsed?.platform?.mediaType || prev.type,
      artist: !prev.artist && parsed?.platform ? parsed.platform.name : prev.artist,
      title: !prev.title && parsed?.titleHint ? parsed.titleHint : prev.title,
      provider: parsed?.platform?.providerId || '',
    }));
  };

  const handleSubmit = async () => {
    const cleanUrl = urlForm.url.trim();
    if (!/^https?:\/\/\S+/i.test(cleanUrl)) {
      setValidationError('Enter a valid HTTPS URL or paste a link from a supported app.');
      return;
    }
    const parsed = identifyPlatformFromUrl(cleanUrl);
    if (parsed.error) {
      setValidationError(parsed.error);
      return;
    }
    const finalTitle = urlForm.title.trim() || parsed.titleHint || activePlatform?.name || 'Shared Media';
    setValidationError('');
    await onSubmitSource?.({
      title: finalTitle,
      artist: urlForm.artist.trim() || parsed.platform?.name || '',
      type: urlForm.type,
      url: cleanUrl,
      provider: parsed.platform?.providerId || urlForm.provider.trim(),
      mediaIdentifier: parsed.mediaIdentifier || undefined,
      drmScheme: urlForm.drmScheme,
      drmLicenseUrl: urlForm.drmLicenseUrl.trim(),
      drmCertificateUrl: urlForm.drmCertificateUrl.trim(),
      drmContentId: urlForm.drmContentId.trim(),
    });
  };

  return (
    <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <AppText variant="micro" color={colors.orange}>
            STREAM FROM THIRD-PARTY SOURCE
          </AppText>
          <AppText variant="caption" color={colors.textMuted}>
            Discover installed streaming apps on this device or paste a direct stream URL (HLS, DASH, MP4, MP3).
          </AppText>
        </View>
        <Pressable onPress={() => setShowMatrix((v) => !v)} style={styles.matrixBtn}>
          <AppText variant="micro" color={colors.yellow}>
            {showMatrix ? 'HIDE MATRIX' : 'COMPATIBILITY'}
          </AppText>
        </Pressable>
      </View>

      {showMatrix ? (
        <View style={styles.matrixBox}>
          {matrixRows.map((row) => {
            const info = describeIntegrationMode(row.integrationMode);
            return (
              <View key={row.id} style={styles.matrixRow}>
                <View style={{ flex: 1 }}>
                  <AppText variant="caption" weight="700">
                    {row.name}
                  </AppText>
                  <AppText variant="micro" color={colors.textFaint} numberOfLines={2}>
                    {row.limitation}
                  </AppText>
                </View>
                <Badge
                  label={info.shortLabel}
                  tone={row.capabilities.synchronizedPlayback ? 'yellow' : 'orange'}
                />
              </View>
            );
          })}
        </View>
      ) : null}

      <AppText variant="micro" color={colors.textMuted} style={styles.sectionLabel}>
        INSTALLED ON THIS DEVICE
      </AppText>
      {discovering ? (
        <View style={styles.discoverLoading}>
          <ActivityIndicator size="small" color={colors.orange} />
          <AppText variant="caption" color={colors.textMuted}>
            Querying installed apps…
          </AppText>
        </View>
      ) : discovery.installedApps.length > 0 ? (
        <View style={styles.appGrid}>
          {discovery.installedApps.map((app) => {
            const selected = activePlatform?.id === app.id;
            return (
              <Pressable
                key={app.id}
                onPress={() => handleSelectApp(app)}
                style={[styles.appTile, selected && styles.appTileSelected]}
              >
                <View style={[styles.appDot, { backgroundColor: app.accent || colors.orange }]}>
                  <Icon name={app.icon || 'video'} size={15} color={colors.offWhite} />
                </View>
                <View style={{ flex: 1 }}>
                  <AppText variant="caption" weight="800" numberOfLines={1}>
                    {app.detectedAppName || app.name}
                  </AppText>
                  <AppText variant="micro" color={app.capabilities.synchronizedPlayback ? colors.yellow : colors.textFaint} numberOfLines={1}>
                    {app.capabilities.synchronizedPlayback ? 'Embed Sync' : 'Companion'}
                  </AppText>
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <AppText variant="caption" color={colors.textFaint} style={{ marginBottom: spacing.sm }}>
          No registered third-party streaming apps were detected on this device; choose any platform or paste a direct stream link below.
        </AppText>
      )}

      {discovery.notInstalledPlatforms.length > 0 ? (
        <>
          <AppText variant="micro" color={colors.textFaint} style={styles.sectionLabel}>
            SUPPORTED PLATFORMS (LINK / WEB)
          </AppText>
          <View style={styles.chipWrap}>
            {discovery.notInstalledPlatforms.map((app) => {
              const selected = activePlatform?.id === app.id;
              return (
                <Pressable
                  key={app.id}
                  onPress={() => handleSelectApp(app)}
                  style={[styles.platformChip, selected && styles.platformChipActive]}
                >
                  <AppText variant="micro" color={selected ? colors.black : colors.textMuted}>
                    {app.name}
                  </AppText>
                </Pressable>
              );
            })}
            <Pressable
              onPress={() => handleSelectApp(null)}
              style={[styles.platformChip, !activePlatform && styles.platformChipActive]}
            >
              <AppText variant="micro" color={!activePlatform ? colors.black : colors.textMuted}>
                Direct HLS / DASH / MP4
              </AppText>
            </Pressable>
          </View>
        </>
      ) : null}

      {activePlatform && activeMode ? (
        <View style={styles.capabilityCard}>
          <View style={styles.capabilityTop}>
            <Badge
              label={activeMode.label}
              tone={activePlatform.capabilities.synchronizedPlayback ? 'yellow' : 'orange'}
            />
            {activePlatform.capabilities.drmRestricted ? (
              <Badge label="DRM" tone="neutral" />
            ) : null}
          </View>
          <AppText variant="caption" color={colors.textMuted}>
            {activePlatform.limitation}
          </AppText>
          <Pressable onPress={handleOpenSelectedApp} style={styles.launchBtn}>
            <Icon name="share" size={14} color={colors.orange} />
            <AppText variant="caption" weight="700" color={colors.orange}>
              Open {activePlatform.detectedAppName || activePlatform.name} to copy share link
            </AppText>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.form}>
        <Input
          label={activePlatform ? `${activePlatform.name.toUpperCase()} LINK` : 'MEDIA URL (STREAM OR PLATFORM LINK)'}
          value={urlForm.url}
          onChangeText={handleUrlChange}
          placeholder={activePlatform?.sampleUrl || 'https://media.example/stream.m3u8'}
          autoCapitalize="none"
          keyboardType="url"
        />
        <Input
          label="TITLE"
          value={urlForm.title}
          onChangeText={(value) => setUrlForm((prev) => ({ ...prev, title: value }))}
          placeholder="Video or track title"
          maxLength={160}
        />
        <Input
          label="ARTIST / SOURCE LABEL"
          value={urlForm.artist}
          onChangeText={(value) => setUrlForm((prev) => ({ ...prev, artist: value }))}
          placeholder="Optional"
          maxLength={120}
        />

        <View style={styles.typeRow}>
          {['audio', 'video'].map((type) => (
            <Pressable
              key={type}
              onPress={() => setUrlForm((prev) => ({ ...prev, type }))}
              style={[styles.typeButton, urlForm.type === type && styles.typeButtonActive]}
            >
              <Icon
                name={type === 'audio' ? 'music' : 'video'}
                size={15}
                color={urlForm.type === type ? colors.black : colors.textMuted}
              />
              <AppText
                variant="caption"
                weight="800"
                color={urlForm.type === type ? colors.black : colors.textMuted}
              >
                {type.toUpperCase()}
              </AppText>
            </Pressable>
          ))}
        </View>

        {!activePlatform ? (
          <View>
            <AppText variant="caption" color={colors.textMuted} style={{ marginBottom: 6 }}>
              DIRECT STREAM DRM (OPTIONAL)
            </AppText>
            <View style={styles.drmChips}>
              {DRM_OPTIONS.map((option) => (
                <Pressable
                  key={option.value || 'none'}
                  onPress={() =>
                    setUrlForm((prev) => ({
                      ...prev,
                      drmScheme: option.value,
                      drmLicenseUrl: option.value ? prev.drmLicenseUrl : '',
                    }))
                  }
                  style={[
                    styles.drmChip,
                    urlForm.drmScheme === option.value && styles.drmChipActive,
                  ]}
                >
                  <AppText
                    variant="micro"
                    color={urlForm.drmScheme === option.value ? colors.black : colors.textMuted}
                  >
                    {option.label.toUpperCase()}
                  </AppText>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {!activePlatform && urlForm.drmScheme ? (
          <Input
            label="LICENSE URL"
            value={urlForm.drmLicenseUrl}
            onChangeText={(value) => setUrlForm((prev) => ({ ...prev, drmLicenseUrl: value }))}
            placeholder="https://provider.example/license"
            autoCapitalize="none"
            keyboardType="url"
          />
        ) : null}

        {validationError ? (
          <View style={styles.errorBox}>
            <Icon name="close" size={14} color={colors.orange} />
            <AppText variant="caption" color={colors.orange} style={{ flex: 1 }}>
              {validationError}
            </AppText>
          </View>
        ) : null}

        <Button
          title={
            activePlatform && !activePlatform.capabilities.synchronizedPlayback
              ? 'Share companion link to room'
              : 'Add third-party source to room'
          }
          icon="plus"
          onPress={handleSubmit}
          loading={submitting}
          disabled={submitting}
          style={{ marginBottom: spacing.lg }}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    maxHeight: 460,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  matrixBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(255,193,35,0.35)',
    backgroundColor: colors.yellowSoft,
  },
  matrixBox: {
    backgroundColor: colors.modalCard,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: spacing.sm,
    gap: 8,
    marginBottom: spacing.sm,
  },
  matrixRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionLabel: {
    letterSpacing: 1,
    marginBottom: 6,
    marginTop: 4,
  },
  discoverLoading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: spacing.sm,
  },
  appGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: spacing.sm,
  },
  appTile: {
    width: '48%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 9,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.modalCard,
  },
  appTileSelected: {
    borderColor: colors.orange,
    backgroundColor: colors.orangeSoft,
  },
  appDot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: spacing.sm,
  },
  platformChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.modalCard,
  },
  platformChipActive: {
    backgroundColor: colors.yellow,
    borderColor: colors.yellow,
  },
  capabilityCard: {
    backgroundColor: colors.modalCard,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: spacing.sm,
    gap: 6,
    marginBottom: spacing.sm,
  },
  capabilityTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  launchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 4,
  },
  form: {
    gap: spacing.sm,
  },
  typeRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  typeButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.modalCard,
  },
  typeButtonActive: {
    backgroundColor: colors.orange,
    borderColor: colors.orange,
  },
  drmChips: {
    flexDirection: 'row',
    gap: 6,
  },
  drmChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.modalCard,
  },
  drmChipActive: {
    backgroundColor: colors.yellow,
    borderColor: colors.yellow,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 8,
    borderRadius: radius.sm,
    backgroundColor: colors.orangeSoft,
  },
});
