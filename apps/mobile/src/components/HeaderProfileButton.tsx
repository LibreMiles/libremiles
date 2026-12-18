import React, { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { GOOGLE_MARK_ICON } from '../data/assets';
import { useWallet } from '../state/WalletContext';
import { resolveProfileAvatarDisplay } from '../utils/profileAvatar';
import { ProfileTabIcon } from './Icons';

interface ProfileAvatarProps {
  variant?: 'header' | 'surface';
  size?: number;
}

export function ProfileAvatar({ variant = 'header', size = 36 }: ProfileAvatarProps) {
  const { palette, isGuestMode, authUser } = useWallet();
  const [imageLoadFailed, setImageLoadFailed] = useState(false);

  useEffect(() => {
    setImageLoadFailed(false);
  }, [authUser?.avatarUrl, isGuestMode]);

  const avatar = resolveProfileAvatarDisplay({
    isGuestMode,
    authUser,
    imageLoadFailed,
  });

  const radiusStyle = { width: size, height: size, borderRadius: size / 2 };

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
                backgroundColor: palette.tint,
                borderColor: palette.border,
                borderWidth: 1,
              },
        ]}
      >
        <ProfileTabIcon
          color={variant === 'header' ? '#FFFFFF' : palette.accent}
          size={Math.round(size * 0.5)}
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
            borderColor: variant === 'header' ? 'rgba(255, 255, 255, 0.48)' : palette.border,
            borderWidth: 1.5,
          },
        ]}
      >
        <Image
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
          borderColor: variant === 'header' ? 'rgba(255, 255, 255, 0.48)' : '#DCE6EB',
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

export function HeaderProfileButton({ size = 36 }: { size?: number }) {
  const { isGuestMode, setModal } = useWallet();

  return (
    <Pressable
      onPress={() => setModal({ type: 'profile' })}
      accessibilityRole="button"
      accessibilityLabel={isGuestMode ? 'Guest profile and sign in' : 'Profile and account'}
      hitSlop={4}
      style={({ pressed }) => [styles.buttonWrap, pressed && { opacity: 0.78 }]}
    >
      <ProfileAvatar variant="header" size={size} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  buttonWrap: {
    minWidth: 36,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
