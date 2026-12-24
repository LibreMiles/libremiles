module.exports = {
  developer: [
    'README',
    {
      type: 'category',
      label: 'Getting started',
      items: ['local-testing', 'mobile', 'native-release-testing'],
    },
    {
      type: 'category',
      label: 'How it works',
      items: [
        'architecture',
        'wallet-sync',
        {
          type: 'category',
          label: 'Feed',
          link: { type: 'doc', id: 'feed' },
          items: ['feed-agent-drafts', 'feed-publish-backend', 'feed-search-and-illustrations'],
        },
      ],
    },
    {
      type: 'category',
      label: 'Deployment and releases',
      items: ['operations', 'documentation-site'],
    },
  ],
};
