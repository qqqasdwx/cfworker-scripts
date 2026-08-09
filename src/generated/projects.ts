import type { ProjectDefinition } from '../types';

export const PROJECTS = [
  {
    "id": "portal",
    "name": "工具箱首页",
    "description": "公开工具入口页面，第一阶段作为 local Worker 端到端部署样例。",
    "directory": "projects/portal",
    "type": "worker",
    "targetName": "tools-portal",
    "source": {
      "type": "local",
      "directory": "projects/portal"
    },
    "build": {
      "command": "",
      "output": ""
    },
    "deploy": {
      "runtime": "worker",
      "entrypoint": "src/index.ts"
    }
  }
] as const satisfies ProjectDefinition[];
