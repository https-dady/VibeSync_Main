const React = require('react');

const WebView = React.forwardRef((props, ref) => {
  React.useImperativeHandle(ref, () => ({
    injectJavaScript: jest.fn(),
    reload: jest.fn(),
    goBack: jest.fn(),
    goForward: jest.fn(),
    stopLoading: jest.fn(),
  }));
  return React.createElement('WebView', props, props.children || null);
});

WebView.displayName = 'MockWebView';

module.exports = {
  __esModule: true,
  default: WebView,
  WebView,
};
