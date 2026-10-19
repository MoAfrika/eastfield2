UPDATE locations SET settings = jsonb_set(settings, '{address}', to_jsonb('Cnr Kukuku and Red Square Road, Ext 23, Vosloorus, 1475'::text)) WHERE id = 'main';
