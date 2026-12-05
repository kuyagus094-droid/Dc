import chatgptMcp from './chatgpt_mcp.js';

export default {
  key: 'sacred_hasdata',
  name: 'Sacred AI',
  generate(params) {
    return chatgptMcp.generate(params);
  },
};
