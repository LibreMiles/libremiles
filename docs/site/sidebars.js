module.exports = {
  developer: [
    'README',
    {
      type: 'category',
      label: 'Getting started',
      items: ['local-testing', 'environment', 'mobile'],
    },
    {
      type: 'category',
      label: 'How it works',
      items: [
        'architecture',
        'identity-and-settings',
        'privacy',
        'wallet-sync',
        'partner-integrations',
        'partner-sync-status',
        'expiries',
        {
          type: 'category',
          label: 'Feed',
          link: { type: 'doc', id: 'feed' },
          items: ['feed-agent-drafts', 'feed-publish-backend', 'feed-search-and-illustrations'],
        },
        'safari-extension-prototype',
      ],
    },
    {
      type: 'category',
      label: 'Design and website',
      items: ['design', 'lip4-design-improvements', 'design-icons', 'website'],
    },
    {
      type: 'category',
      label: 'Deployment and releases',
      items: ['operations', 'documentation-site'],
    },
  ],
};
