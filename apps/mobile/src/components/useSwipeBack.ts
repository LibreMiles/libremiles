import { useMemo } from 'react';
import { PanResponder, Platform } from 'react-native';

const EDGE_WIDTH = 24;
const CAPTURE_DISTANCE = 12;
const BACK_DISTANCE = 64;

export function useSwipeBack(enabled: boolean, onBack: () => void) {
  return useMemo(() => {
    if (!enabled || Platform.OS !== 'ios') return undefined;

    let start: { x: number; y: number } | undefined;

    const isRightward = (x: number, y: number, distance: number) => {
      if (!start) return false;
      const horizontal = x - start.x;
      return horizontal >= distance && horizontal > Math.abs(y - start.y) * 1.5;
    };

    return PanResponder.create({
      onStartShouldSetPanResponderCapture: ({ nativeEvent }) => {
        const { pageX, pageY, touches } = nativeEvent;
        start =
          touches.length === 1 && pageX <= EDGE_WIDTH
            ? { x: pageX, y: pageY }
            : undefined;
        return false;
      },
      onMoveShouldSetPanResponderCapture: ({ nativeEvent }) =>
        nativeEvent.touches.length === 1 &&
        isRightward(nativeEvent.pageX, nativeEvent.pageY, CAPTURE_DISTANCE),
      onPanResponderRelease: ({ nativeEvent }) => {
        const shouldGoBack = isRightward(
          nativeEvent.pageX,
          nativeEvent.pageY,
          BACK_DISTANCE,
        );
        start = undefined;
        if (shouldGoBack) onBack();
      },
      onPanResponderTerminate: () => {
        start = undefined;
      },
    }).panHandlers;
  }, [enabled, onBack]);
}
