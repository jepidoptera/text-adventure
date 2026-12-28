// Optional calls skip formatting log arguments in normal play and offline builds.
export const debug = typeof process !== 'undefined' && process.env.A2_DEBUG === '1'
    ? console.log.bind(console)
    : undefined;
