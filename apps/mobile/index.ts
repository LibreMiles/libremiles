import './src/auth/cryptoPolyfill';
import { registerRootComponent } from 'expo';
import App from './App';
import { initObservability } from './src/observability/sentry';

// Errors only, scrubbed, and only when EXPO_PUBLIC_SENTRY_DSN is set (#34).
initObservability();

registerRootComponent(App);
