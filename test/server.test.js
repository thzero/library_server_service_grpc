import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import * as grpc from '@grpc/grpc-js';

import '@thzero/library_common/utility/string.js';
import BaseServerGrpcService from '../server.js';

const inject = (target, name, value) => {
	Object.defineProperty(target, name, { value, writable: true, configurable: true });
	return target;
};

const newLogger = () => ({ debug() {}, info() {}, info2() {}, warn() {}, error() {}, exception() {}, fatal() {}, trace() {} });

// grpc metadata exposes get(key) -> array of values
const newCall = (metadata = {}) => ({ metadata: { get: (key) => metadata[key] ?? [] } });

let service;

beforeEach(() => {
	service = new BaseServerGrpcService();
	inject(service, '_logger', newLogger());
	inject(service, '_config', { get: () => null });
});

describe('_correlationId', () => {
	it('reads the first correlationId from the call metadata', () => {
		assert.equal(service._correlationId(newCall({ correlationId: [ 'cid-123' ] })), 'cid-123');
	});

	it('returns null when the metadata carries none', () => {
		assert.equal(service._correlationId(newCall()), null);
	});

	it('throws on a missing call', () => {
		assert.throws(() => service._correlationId(null), /call is null/);
	});
});

describe('_authenticate', () => {
	const configure = (grpcConfig) => { service._configGrpc = grpcConfig; service._authKeys = null; };

	it('returns the correlationId for a valid key', () => {
		configure({ auth: { apiKey: 'secret' } });
		assert.equal(service._authenticate(newCall({ correlationId: [ 'cid-123' ], authorization: [ 'secret' ] })), 'cid-123');
	});

	it('accepts a bearer prefix', () => {
		configure({ auth: { apiKey: 'secret' } });
		assert.doesNotThrow(() => service._authenticate(newCall({ authorization: [ 'Bearer secret' ] })));
	});

	it('accepts any of several keys', () => {
		configure({ auth: { apiKey: [ 'old', 'new' ] } });
		assert.doesNotThrow(() => service._authenticate(newCall({ authorization: [ 'old' ] })));
		assert.doesNotThrow(() => service._authenticate(newCall({ authorization: [ 'new' ] })));
	});

	it('rejects a wrong or missing key with UNAUTHENTICATED', () => {
		configure({ auth: { apiKey: 'secret' } });
		for (const metadata of [ { authorization: [ 'nonsense' ] }, { authorization: [ '' ] }, {} ]) {
			assert.throws(() => service._authenticate(newCall(metadata)), (err) => err.code === grpc.status.UNAUTHENTICATED);
		}
	});

	it('rejects everything when no key is configured', () => {
		configure({});
		assert.throws(() => service._authenticate(newCall({ authorization: [ 'anything' ] })), /Unauthenticated/);
		configure(null);
		assert.throws(() => service._authenticate(newCall({ authorization: [ 'anything' ] })), /Unauthenticated/);
	});

	it('allows everything only when auth is explicitly not required', () => {
		configure({ auth: { required: false } });
		assert.doesNotThrow(() => service._authenticate(newCall()));
	});
});

describe('_handleError', () => {
	it('requires a callback', () => {
		assert.throws(() => service._handleError('cid', new Error('boom'), null), /callback is null/);
	});

	it('does nothing when there is no error', () => {
		let called = false;
		service._handleError('cid', null, () => { called = true; });
		assert.equal(called, false);
	});

	it('hides an unexpected error behind INTERNAL and logs it', () => {
		const logged = [];
		service._logger.exception = (clazz, method, err) => logged.push(err);
		let payload = null;
		const err = new Error('E11000 duplicate key error collection: app.users');
		service._handleError('cid', err, (e) => { payload = e; });
		assert.deepEqual(payload, { code: grpc.status.INTERNAL, message: 'Internal error.' });
		assert.deepEqual(logged, [ err ]);
	});

	it('reports the name and message of an error carrying a grpc status code', () => {
		let payload = null;
		const err = new Error('Unauthenticated.');
		err.code = grpc.status.UNAUTHENTICATED;
		service._handleError('cid', err, (e) => { payload = e; });
		assert.deepEqual(payload, { code: grpc.status.UNAUTHENTICATED, message: 'Error Unauthenticated.' });
	});

	it('trims when only one of name and message is present', () => {
		let payload = null;
		service._handleError('cid', { message: 'boom', code: grpc.status.NOT_FOUND }, (err) => { payload = err; });
		assert.deepEqual(payload, { code: grpc.status.NOT_FOUND, message: 'boom' });

		service._handleError('cid', { name: 'Bad', code: grpc.status.INVALID_ARGUMENT }, (err) => { payload = err; });
		assert.deepEqual(payload, { code: grpc.status.INVALID_ARGUMENT, message: 'Bad' });
	});
});

describe('_start', () => {
	it('requires a grpc config with a port', async () => {
		await assert.rejects(() => service._start('cid'), /config.grpc is null/);
		service._configGrpc = {};
		await assert.rejects(() => service._start('cid'), /config.grpc.port is null/);
	});
});

describe('_serverCredentials', () => {
	it('refuses to run without TLS unless secure is false', () => {
		service._configGrpc = { port: 1 };
		assert.throws(() => service._serverCredentials('cid'), /config.grpc.tls is required/);
		service._configGrpc = { port: 1, secure: true };
		assert.throws(() => service._serverCredentials('cid'), /config.grpc.tls is required/);
		service._configGrpc = { port: 1, secure: false };
		assert.equal(service._serverCredentials('cid')._isSecure(), false);
	});

	it('rejects tls combined with secure false', () => {
		service._configGrpc = { port: 1, secure: false, tls: { key: 'x', cert: 'x' } };
		assert.throws(() => service._serverCredentials('cid'), /config.grpc.secure is false/);
	});

	it('requires a key and cert when tls is configured', () => {
		service._configGrpc = { port: 1, tls: { cert: 'x' } };
		assert.throws(() => service._serverCredentials('cid'), /config.grpc.tls.key is empty/);
		service._configGrpc = { port: 1, tls: { key: 'x' } };
		assert.throws(() => service._serverCredentials('cid'), /config.grpc.tls.cert is empty/);
	});
});
