import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { GOOGLE_MARK_ICON } from '../data/assets';
import { useWallet } from '../state/WalletContext';
import { resolveProfileAvatarDisplay } from '../utils/profileAvatar';
import { ProfileTabIcon } from './Icons';

interface ProfileAvatarProps {
  variant?: 'header' | 'surface' | 'tab';
  selected?: boolean;
  size?: number;
}

export function ProfileAvatar({
  variant = 'header',
  size = 36,
  selected = false,
}: ProfileAvatarProps) {
  const { palette, isGuestMode, authUser } = useWallet();
  const [imageLoadFailed, setImageLoadFailed] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Reset the image failure state only when the avatar or guest mode changes.
  useEffect(() => {
    setImageLoadFailed(false);
  }, [authUser?.avatarUrl, isGuestMode]);

  const avatar = resolveProfileAvatarDisplay({
    isGuestMode,
    authUser,
    imageLoadFailed,
  });

  const radiusStyle = { width: size, height: size, borderRadius: size / 2 };
  const isTab = variant === 'tab';
  const tabBorderColor = selected ? palette.accent : palette.border;

  if (avatar.kind === 'guest') {
    return (
      <View
        style={[
          styles.avatarFrame,
          radiusStyle,
          variant === 'header'
            ? {
                backgroundColor: 'rgba(255, 255, 255, 0.18)',
                borderColor: 'rgba(255, 255, 255, 0.28)',
                borderWidth: 1,
              }
            : {
                backgroundColor:
                  isTab && !selected ? palette.surfaceSoft : palette.tint,
                borderColor: isTab ? tabBorderColor : palette.border,
                borderWidth: 1,
              },
        ]}
      >
        <ProfileTabIcon
          color={
            variant === 'header'
              ? '#FFFFFF'
              : isTab && !selected
                ? palette.dim
                : palette.accent
          }
          size={Math.round(size * (isTab ? 0.62 : 0.5))}
        />
      </View>
    );
  }

  if (avatar.kind === 'google-photo') {
    return (
      <View
        style={[
          styles.avatarFrame,
          radiusStyle,
          {
            backgroundColor: '#FFFFFF',
            borderColor:
              variant === 'header'
                ? 'rgba(255, 255, 255, 0.48)'
                : isTab
                  ? tabBorderColor
                  : palette.border,
            borderWidth: 1.5,
          },
        ]}
      >
        <Image
          key={avatar.uri}
          source={{ uri: avatar.uri }}
          onError={() => setImageLoadFailed(true)}
          style={styles.photoImage}
          resizeMode="cover"
        />
      </View>
    );
  }

  const googleMarkSize = Math.round(size * 0.54);
  return (
    <View
      style={[
        styles.avatarFrame,
        radiusStyle,
        {
          backgroundColor: '#FFFFFF',
          borderColor:
            variant === 'header'
              ? 'rgba(255, 255, 255, 0.48)'
              : isTab
                ? tabBorderColor
                : '#DCE6EB',
          borderWidth: 1,
        },
      ]}
    >
      <Image
        source={GOOGLE_MARK_ICON}
        style={{ width: googleMarkSize, height: googleMarkSize }}
        resizeMode="contain"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  avatarFrame: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  photoImage: {
    width: '100%',
    height: '100%',
  },
});
