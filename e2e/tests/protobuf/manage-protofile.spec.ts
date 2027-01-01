import { test, expect } from '../../playwright';
import {
  buildGrpcCommonLocators,
  closeAllCollections,
  closeRequestTabDiscardingChanges,
  openCollectionSettings,
  openFolderRequest,
  selectCollectionPaneTab,
  selectEnvironment
} from '../../pages';
import { buildCollectionSettingsPanelLocators } from '../../pages/collection/settings';

// Tests share the app set up in the hooks below. Serial mode keeps them in one group on one worker,
// so afterAll runs once at the end instead of between tests on a reused app.
test.describe.serial('manage protofile', () => {
  test.beforeAll(async ({ pageWithUserData: page }) => {
    await page.locator('#sidebar-collection-name').filter({ hasText: 'Grpcbin' }).click();
    await selectEnvironment(page, 'GrpcEnv');
  });

  test.afterAll(async ({ pageWithUserData: page }) => {
    await closeAllCollections(page);
  });

  test('protofiles, import paths from bruno.json are visible in the protobuf settings', async ({ pageWithUserData: page }) => {
    await page.locator('#sidebar-collection-name').filter({ hasText: 'Grpcbin' }).click();

    await selectCollectionPaneTab(page, 'protobuf');

    // Wait for protobuf settings to load
    const protobufProtoFilesSection = page.getByTestId('protobuf-proto-files-section');
    await protobufProtoFilesSection.waitFor({ state: 'visible' });

    // Check proto files table
    const protoFilesTable = page.getByTestId('protobuf-proto-files-table');
    await expect(protoFilesTable).toBeVisible();

    // Wait for table data to load by checking for a known cell
    const file = page.getByRole('cell', { name: 'product.proto', exact: true });
    await expect(file).toBeVisible();

    const { paneTabs } = buildGrpcCommonLocators(page);
    await expect(paneTabs.collectionSettingsTab('protobuf').getByTestId('status-dot')).toBeVisible();
    await expect(paneTabs.collectionSettingsTab('settings').getByTestId('status-dot')).toBeVisible();

    const filePath = page.getByRole('cell', { name: './protos/services/product.proto' });
    await expect(filePath).toBeVisible();

    // Check import paths table
    const importPathsTable = page.getByTestId('protobuf-import-paths-table');
    await expect(importPathsTable).toBeVisible();

    // Wait for import paths table data to load
    const importPath = page.getByRole('cell', { name: './protos/types', exact: true });
    await expect(importPath).toBeVisible();

    // Wait for invalid file path cell to appear
    const invalidFilePath = page.getByRole('cell', { name: 'invalid-file-path.proto', exact: true });
    await expect(invalidFilePath).toBeVisible();

    const invalidImportPath = page.getByRole('cell', { name: './protos/invalid-import-path', exact: true });
    await expect(invalidImportPath).toBeVisible();

    const collectionPathAsImportPath = page.getByRole('cell', { name: '.', exact: true });
    const collectionPathName = page.getByRole('cell', { name: /^pw-collection-/ });

    // Invalid messages using test IDs
    const invalidProtoFilesMessage = page.getByTestId('protobuf-invalid-files-message');
    const invalidImportPathsMessage = page.getByTestId('protobuf-invalid-import-paths-message');

    await expect(invalidProtoFilesMessage).toBeVisible();
    await expect(invalidImportPathsMessage).toBeVisible();

    // Wait for collection path cells to appear
    await expect(collectionPathAsImportPath).toBeVisible();
    await expect(collectionPathName).toBeVisible();

    await page.getByRole('row', { name: 'invalid-file-path.proto' }).getByTestId('protobuf-remove-file-button').click();

    await expect(page.getByRole('cell', { name: 'invalid-file-path.proto', exact: true })).not.toBeVisible();
    await expect(invalidProtoFilesMessage).not.toBeVisible();

    await page.getByRole('row', { name: './protos/invalid-import-path' }).getByTestId('protobuf-remove-import-path-button').click();

    await expect(page.getByRole('cell', { name: './protos/invalid-import-path', exact: true })).not.toBeVisible();
    await expect(invalidImportPathsMessage).not.toBeVisible();

    // Save the changes to persist them to bruno.json
    await page.getByRole('button', { name: 'Save' }).click();
  });

  test('order.proto loads methods successfully when selected', async ({ pageWithUserData: page }) => {
    await page.locator('#sidebar-collection-name').filter({ hasText: 'Grpcbin' }).click();
    await page.getByText('HelloService').click();
    await page.getByText('SayHello').click();

    // Wait for gRPC query URL container to load
    const grpcQueryUrlContainer = page.getByTestId('grpc-query-url-container');
    await grpcQueryUrlContainer.waitFor({ state: 'visible' });

    await page.getByText('Using Reflection').click();
    await page.getByText('Proto FileReflection').click();

    // Use more specific selector for proto file selection
    await page.locator('div').filter({ hasText: /^order\.proto\.\/protos\/services\/order\.proto$/ }).first().click();

    // Use test ID for method selection
    const grpcMethodsDropdown = page.getByTestId('grpc-methods-dropdown');
    await grpcMethodsDropdown.click();
    const method = page.getByTestId('grpc-method-item').filter({ hasText: /^CreateOrderunary$/ }).first();
    await expect(method).toBeVisible();
    await method.click();
    const requestTab = page.getByRole('tab', { name: 'gRPC sayHello' });
    await requestTab.hover();
    await requestTab.getByTestId('request-tab-close-icon').click({ force: true });
    const dontSaveBtn = page.getByRole('button', { name: 'Don\'t Save' });
    // Wait for actionability
    await expect(dontSaveBtn).toBeVisible();
    await dontSaveBtn.click();
  });

  test('product.proto fails to load methods when selected', async ({ pageWithUserData: page }) => {
    await page.locator('#sidebar-collection-name').filter({ hasText: 'Grpcbin' }).click();
    await page.getByText('HelloService').click();
    await page.getByText('SayHello').click();

    // Wait for gRPC query URL container to load
    const grpcQueryUrlContainer = page.getByTestId('grpc-query-url-container');
    await grpcQueryUrlContainer.waitFor({ state: 'visible' });

    await page.getByText('Using Reflection').click();
    await page.getByText('Proto FileReflection').click();

    // Use more specific selector for proto file selection
    await page.locator('div').filter({ hasText: /^product\.proto\.\/protos\/services\/product\.proto$/ }).first().click();

    // Verify the error message is visible (auto-retrying)
    await expect(page.getByText(/^Failed to load gRPC methods/).first()).toBeVisible();

    // Check that methods dropdown is not visible when loading fails
    const methodsDropdown = page.getByTestId('grpc-methods-dropdown');
    await expect(methodsDropdown).not.toBeVisible();

    const requestTab = page.getByRole('tab', { name: 'gRPC sayHello' });
    await requestTab.hover();
    await requestTab.getByTestId('request-tab-close-icon').click();
    const dontSaveBtn = page.getByRole('button', { name: 'Don\'t Save' });
    await expect(dontSaveBtn).toBeVisible();
    await dontSaveBtn.click();
  });

  test('product.proto successfully loads methods once import path is provided', async ({ pageWithUserData: page }) => {
    await page.locator('#sidebar-collection-name').filter({ hasText: 'Grpcbin' }).click();
    // add import path within Settings → Protobuf
    await selectCollectionPaneTab(page, 'protobuf');

    // Wait for protobuf settings to load
    const protobufImportPathsSection = page.getByTestId('protobuf-import-paths-section');
    await protobufImportPathsSection.waitFor({ state: 'visible' });
    const importPathTable = page.getByTestId('protobuf-import-paths-table');
    await expect(importPathTable).toBeVisible();

    // Use test ID for checkbox
    const checkbox = page.getByRole('row', { name: 'Enable this import path types' }).getByTestId('protobuf-import-path-checkbox');
    await checkbox.click();

    // Save the changes to persist them to bruno.json
    await page.getByRole('button', { name: 'Save' }).click();

    // Now test that product.proto can load methods successfully
    await page.getByText('HelloService').click();
    await page.getByText('SayHello').click();

    // Wait for gRPC query URL container to load
    const grpcQueryUrlContainer = page.getByTestId('grpc-query-url-container');
    await grpcQueryUrlContainer.waitFor({ state: 'visible' });

    await page.getByText('Using Reflection').click();
    await page.getByText('Proto FileReflection').click();

    // Use more specific selector for proto file selection
    await page.locator('div').filter({ hasText: /^product\.proto\.\/protos\/services\/product\.proto$/ }).first().click();
    const grpcMethodsDropdown = page.getByTestId('grpc-methods-dropdown');
    await grpcMethodsDropdown.click();
    const method = page.getByTestId('grpc-methods-list').filter({ hasText: 'CreateProductunary' }).first();
    await expect(method).toBeVisible();
    await method.click();

    // Clean up
    const requestTab = page.getByRole('tab', { name: 'gRPC sayHello' });
    await requestTab.hover();
    await requestTab.getByTestId('request-tab-close-icon').click({ force: true });
    await page.getByRole('button', { name: 'Don\'t Save' }).click();
  });

  test('proto file dropdown settings button opens Settings → Protobuf', async ({ pageWithUserData: page }) => {
    const { method, protoFile, request, paneTabs, tabs } = buildGrpcCommonLocators(page);
    const settings = buildCollectionSettingsPanelLocators(page);

    await test.step('Navigate collection settings to Overview, with the Settings tab left on Presets', async () => {
      await openCollectionSettings(page, 'Grpcbin');
      await selectCollectionPaneTab(page, 'presets');
      await selectCollectionPaneTab(page, 'overview');
    });

    await test.step('Open the gRPC request and switch the proto dropdown to proto file mode', async () => {
      await openFolderRequest(page, 'Grpcbin', 'HelloService', 'sayHello');
      await request.queryUrlContainer().waitFor({ state: 'visible' });
      await expect(method.dropdown()).toBeVisible({ timeout: 30000 });
      await protoFile.dropdownTrigger().click();
      await protoFile.modeToggle().click();
      await expect(protoFile.collectionSettingsButton()).toBeVisible();
    });

    await test.step('Click the collection settings button in the proto files tab', async () => {
      await protoFile.collectionSettingsButton().click();
    });

    await test.step('Collection settings open on Settings → Protobuf', async () => {
      await expect(tabs.collectionSettingsTab()).toBeVisible();
      await expect(paneTabs.collectionSettingsTab('settings')).toContainClass('active');
      await expect(paneTabs.collectionSettingsTab('protobuf')).toHaveAttribute('aria-selected', 'true');
      await expect(settings.protobufProtoFilesSection()).toBeVisible();
    });

    await test.step('Close the gRPC request tab, discarding the mode switch', async () => {
      await closeRequestTabDiscardingChanges(page, 'sayHello');
    });
  });
});
