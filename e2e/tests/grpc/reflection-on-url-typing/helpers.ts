import { test, expect, type Page, type ToastLog } from '../../../playwright';
import { buildGrpcCommonLocators, openCollection } from '../../../pages';

const COLLECTION_NAME = 'GrpcUrlTyping';
export const SERVED_URL = 'grpc://localhost:50051';
export const UNSERVED_URL = 'grpc://localhost:50052';
/** Mirrors REFLECTION_DEBOUNCE_MS in useReflectionManagement, keep in sync. */
export const REFLECTION_DEBOUNCE_MS = 3000;
export const REFLECTION_TIMEOUT_MS = REFLECTION_DEBOUNCE_MS + 30000;
export const LOADED_FROM_REFLECTION = /^Loaded \d+ gRPC methods from reflection$/;
export const FAILED_TO_LOAD = /^Failed to load gRPC methods: /;
/** Mirrors NO_ENDPOINT in useReflectionManagement, keep in sync. */
const NO_ENDPOINT = 'Please enter a valid gRPC server URL';

/**
 * Every toast reflection has emitted so far, in order, so a spec can assert on the ones it
 * did *not* provoke as well as the ones it did.
 * @param toasts - The toast log recorded for the page
 */
export const reflectionToasts = async (toasts: ToastLog) =>
  (await toasts.messages()).filter((message) => /gRPC methods/.test(message));

/**
 * Every "enter an endpoint" toast raised so far, so a spec can count the one a step provoked
 * rather than match a visible leftover from an earlier step.
 * @param toasts - The toast log recorded for the page
 */
export const noEndpointToasts = async (toasts: ToastLog) =>
  (await toasts.messages()).filter((message) => message === NO_ENDPOINT);

/**
 * Open the SayHello request, whose fixture carries no url, so reflection has nothing to go on yet.
 * @param page - The page object
 */
export const openBlankGrpcRequest = async (page: Page) => {
  await test.step('open the request, which starts without a url', async () => {
    const locators = buildGrpcCommonLocators(page);

    await openCollection(page, COLLECTION_NAME);
    await locators.sidebar.request('SayHello').click();
    await expect(locators.tabs.activeRequestTab()).toContainText('SayHello', { timeout: 30000 });
  });
};
