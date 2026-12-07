/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const licensesCol = new Collection({
      type: 'base',
      name: 'omnicanal_licenses',
      listRule: '',
      viewRule: '',
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        {
          name: 'license_key',
          type: 'text',
          required: true,
          max: 140
        },
        {
          name: 'canonical_tenant_id',
          type: 'text',
          required: false,
          max: 140
        },
        {
          name: 'slug',
          type: 'text',
          required: false,
          max: 140
        },
        {
          name: 'tenant_json',
          type: 'text',
          required: false,
          max: 5000000
        },
        {
          name: 'last_seq',
          type: 'number',
          required: false,
          onlyInt: true
        },
        {
          name: 'updated_at_iso',
          type: 'text',
          required: false,
          max: 64
        }
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_omni_lic_key ON omnicanal_licenses (license_key)',
        'CREATE INDEX idx_omni_lic_slug ON omnicanal_licenses (slug)'
      ]
    })
    app.save(licensesCol)

    const recordsCol = new Collection({
      type: 'base',
      name: 'omnicanal_records',
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        {
          name: 'sync_key',
          type: 'text',
          required: true,
          max: 320
        },
        {
          name: 'license_key',
          type: 'text',
          required: true,
          max: 140
        },
        {
          name: 'table_name',
          type: 'text',
          required: true,
          max: 120
        },
        {
          name: 'record_id',
          type: 'text',
          required: true,
          max: 160
        },
        {
          name: 'row_json',
          type: 'text',
          required: false,
          max: 10000000
        },
        {
          name: 'is_deleted',
          type: 'bool',
          required: false
        },
        {
          name: 'seq',
          type: 'number',
          required: false,
          onlyInt: true
        },
        {
          name: 'updated_at_iso',
          type: 'text',
          required: false,
          max: 64
        }
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_omni_rec_sync_key ON omnicanal_records (sync_key)',
        'CREATE INDEX idx_omni_rec_lic_seq ON omnicanal_records (license_key, seq)',
        'CREATE INDEX idx_omni_rec_lic_tbl ON omnicanal_records (license_key, table_name)'
      ]
    })
    app.save(recordsCol)
  },
  (app) => {
    try {
      const rec = app.findCollectionByNameOrId('omnicanal_records')
      if (rec) app.delete(rec)
    } catch (_) {}
    try {
      const lic = app.findCollectionByNameOrId('omnicanal_licenses')
      if (lic) app.delete(lic)
    } catch (_) {}
  }
)
