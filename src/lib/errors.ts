export class AppError extends Error {
  constructor(message:string,public readonly statuscode:number,public readonly retryable=false,public readonly retryAfterMS?:number,) {
    super(message);
    this.name=new.target.name;
  }
}

export class BadRequestError extends AppError{
    constructor(message="Bad Request",statuscode=400) {
        super(message, statuscode);
        this.name="BadRequestError";
    }
}

export class RateLimitError extends AppError {
  constructor(retryAfterMS?: number) {
    super("Rate limit reached", 429, true, retryAfterMS);
  }
}
export class AuthError extends AppError{
    constructor(message="Authentication error",statuscode=401){
        super(message, statuscode);
        this.name="AuthError";
    }
}

export class ProviderError extends AppError {
  constructor(message = "Provider returned an error",retryable=false,retryAfterMS?:number,status:number=502){
    super(message, status, retryable, retryAfterMS);
  }
}

export class ModelNotFoundError extends AppError {

  constructor(model: string) {
    super(`Model '${model}' was not found or is unavailable`,404);
    this.name = "ModelNotFoundError";
  }
}
export class DataBaseError extends AppError {

  constructor(message:string) {
    super(message,500);
    this.name = "DataBaseError";
  }
}
