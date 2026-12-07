//@ts-check

'use strict';

const path = require('path');
const webpack = require('webpack');
const TerserPlugin = require('terser-webpack-plugin');

/**@type {import('webpack').Configuration}*/
const webConfig = {
  target: 'webworker',
  entry: {
    'extensao-web': './fontes/extensao-web.ts',
    'testes/e2e/web/index': './testes/e2e/web/index.ts'
  },
  output: {
    path: path.resolve(__dirname, 'dist'),
    filename: '[name].js',
    libraryTarget: 'commonjs2',
    devtoolModuleFilenameTemplate: '../[resource-path]'
  },
  devtool: 'source-map',
  externals: {
    vscode: 'commonjs vscode'
  },
  resolve: {
    mainFields: ['browser', 'module', 'main'],
    extensions: ['.ts', '.js'],
    fallback: {
      // Polyfills needed for antlr4ts
      'assert': require.resolve('assert/'),
      
      // Polyfills needed for @vscode/debugadapter
      'url': require.resolve('url/'),
      
      // Polyfills for other dependencies
      'timers': require.resolve('timers-browserify'),
      'tty': false, // Not needed in browser
      
      // Node.js core modules - exclude these
      'fs': false,
      'path': false,
      'os': false,
      'crypto': false,
      'stream': false,
      'util': false,
      'buffer': false,
      'process': false,
      'net': false,
      'readline': false,
      'child_process': false
    }
  },
  plugins: [
    new webpack.ProvidePlugin({
      process: 'process/browser',
    }),
  ],
  module: {
    rules: [
      {
        test: /\.ts$/,
        exclude: /node_modules/,
        use: [
          {
            loader: 'ts-loader',
            options: {
              transpileOnly: true,
              compilerOptions: {
                module: 'esnext',
                rootDir: '.',
              }
            }
          }
        ]
      }
    ]
  },
  // O núcleo de Delégua (desde 1.29.1) e os dialetos não dependem mais de
  // `constructor.name`, mas bibliotecas ainda podem depender. Por segurança,
  // a minificação não renomeia classes nem funções (como `--keep-names` no esbuild).
  optimization: {
    minimizer: [
      new TerserPlugin({
        terserOptions: {
          keep_classnames: true,
          keep_fnames: true
        }
      })
    ]
  },
  performance: {
    hints: false
  },
  ignoreWarnings: [
    {
      module: /delegua-node/,
      message: /Critical dependency/
    },
    {
      module: /delprops[\\/]descobridor/,
      message: /Critical dependency/
    },
    {
      module: /delprops[\\/]sistema-arquivos-node/,
      message: /Critical dependency/
    }
  ]
};

module.exports = webConfig;