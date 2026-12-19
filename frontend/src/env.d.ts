interface Error {
  code?: string;
  statusCode?: number;
  sessionExpired?: boolean;
  navigationInterrupted?: boolean;
  noFreeName?: boolean;
}
interface Window {
  showDirectoryPicker?(options: {
    id: string;
    mode: 'readwrite';
    startIn: 'downloads';
  }): Promise<FileSystemDirectoryHandle>;
}
