import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { captureError } from '../observability/sentry';

type Props = { children: React.ReactNode };
type State = { hasError: boolean };

/**
 * Root error boundary (issues #21, #34). Shows a plain fallback instead of a
 * blank screen and reports the (scrubbed) error when observability is on.
 * Deliberately theme-free so it still renders if providers above it fail.
 */
export class AppErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error): void {
    captureError(error, 'render_error');
  }

  private retry = (): void => {
    this.setState({ hasError: false });
  };

  render(): React.ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Something went wrong</Text>
        <Text style={styles.body}>
          LibreMiles hit an unexpected error. Your saved accounts are still on
          this device.
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={this.retry}
          style={styles.button}
        >
          <Text style={styles.buttonText}>Try again</Text>
        </Pressable>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
  },
  title: { fontSize: 20, fontWeight: '700', textAlign: 'center' },
  body: { fontSize: 14, textAlign: 'center', opacity: 0.75 },
  button: {
    marginTop: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 999,
    backgroundColor: '#006D58',
  },
  buttonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});
